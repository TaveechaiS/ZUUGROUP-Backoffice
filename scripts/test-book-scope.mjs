// TASK-313/317: PROJECT_SCOPE=book hides what the project book does not cover; unset = unchanged.
// Offline. Run: node --no-warnings --loader ./scripts/ts-test-loader.mjs scripts/test-book-scope.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Prisma } from '../src/generated/prisma/client.ts';
import { canSeePage } from '../src/config/access.ts';
import { ADMIN_PAGES } from '../src/config/navigation.ts';
import {
  BOOK_HIDDEN_APIS,
  BOOK_HIDDEN_PAGES,
  hiddenByScope,
  roleSelectable,
} from '../src/config/project-scope.ts';

const requireHost = createRequire(import.meta.url);
const ROLES = ['ADMIN', 'SALES', 'SUPERVISOR', 'MANAGER', 'CEO', 'ACCOUNTING_CFO'];
const original = process.env.PROJECT_SCOPE;
const setScope = (value) => {
  if (value === undefined) delete process.env.PROJECT_SCOPE;
  else process.env.PROJECT_SCOPE = value;
};

// Loads app modules (with @/ imports) the way Next would, with real npm packages.
function load(file) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(path.resolve(file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, {
    exports,
    process,
    URL,
    Headers,
    require(name) {
      if (name.startsWith('@/')) return load('src/' + name.slice(2) + '.ts');
      if (name.startsWith('./'))
        return load(path.join(path.dirname(path.resolve(file)), name + '.ts'));
      return requireHost(name);
    },
  });
  return exports;
}
const { NextRequest } = requireHost('next/server');
const { proxy } = load('src/proxy.ts');
const call = (url, method = 'GET') => proxy(new NextRequest('http://localhost' + url, { method }));
const rewrite = (response) => response.headers.get('x-middleware-rewrite') ?? '';

// ---- App loader with stubbed DB, auth and HTTP (no network, no database).
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
const DATE_OBJECTS = ['createdAt', 'submittedAt', 'occurredAt', 'lastLoginAt', 'updatedAt'];
const TEXTS =
  /^(id|code|name|label|status|unit|action|method|payee|productName|lotNumber|warehouseName|customerName|categoryName|submittedBy|actorName|employeeCode|roleName|invoiceCode|invoiceId)$/;
// A result row that answers any column the code reads: dates as dates, *On/*Date as days,
// names as text, everything else (counts, amounts) as numbers.
function fakeRow(extra = {}, columns = []) {
  const target = { id: crypto.randomUUID() };
  const value = (key) =>
    DATE_OBJECTS.includes(key)
      ? new Date()
      : key === 'month'
        ? today.slice(0, 7)
        : key === 'period' || /(On|Date|Until|ExpiresAt)$/.test(key)
          ? today
          : key === 'kind'
            ? 'orders'
            : TEXTS.test(key)
              ? 'T-' + key
              : 1;
  for (const column of columns) if (!(column in target)) target[column] = value(column);
  Object.assign(target, extra);
  return new Proxy(target, {
    get(t, key) {
      if (key in t || typeof key !== 'string' || !/^[a-z][A-Za-z0-9]*$/.test(key)) return t[key];
      if (key === 'then' || key === 'toJSON') return undefined;
      return (t[key] = value(key));
    },
  });
}
// The stub transaction returns one row per query, and one activity row per module the SQL unions in.
const fakeTx = {
  async $queryRaw(sql) {
    const text = Array.isArray(sql) ? sql.join('?') : sql.sql;
    // Every alias and table.column in the SQL (extra keys are harmless; missing ones would vanish in JSON).
    const columns = [
      ...[...text.matchAll(/\bAS\s+"?([A-Za-z_]\w*)"?/gi)].map((m) => m[1]),
      ...[...text.matchAll(/\b[a-z]\w*\.([a-z_]\w*)\b/g)].map((m) => m[1]),
    ];
    const modules = [...text.matchAll(/'(\w+)'::text module/g)].map((m) => m[1]);
    return modules.length
      ? modules.map((module) => fakeRow({ module }, columns))
      : [fakeRow({}, columns)];
  },
};
const fakeDb = { $transaction: (fn) => fn(fakeTx) };
let identity = null;
// Components keep the module they first required, so Get delegates to the current role's data.
let currentGet = () => {
  throw Error('No dashboard data');
};
const stubs = {
  '@/service/http': {
    Get: (url) => ({
      then(ok) {
        ok(currentGet(url));
        return { catch() {} };
      },
    }),
  },
  'server-only': {},
  '@/generated/prisma/client': { Prisma },
  '@/server/db/prisma': {
    getPrismaClient: () => fakeDb,
    readWithConnectionRetry: (fn) => fn(fakeDb),
  },
  '@/server/auth/current-user': {
    getCurrentApiUser: async () => identity,
    getCurrentUser: async () => identity,
  },
  'next/link': {
    default: ({ href, children, ...rest }) =>
      React.createElement('a', { ...rest, prefetch: undefined, href: String(href) }, children),
  },
  'next/image': {
    default: ({ src, alt }) => React.createElement('img', { src: String(src), alt }),
  },
};
// Server render runs effects once (React re-renders on the state they set), and opens every
// collapsed admin section, so the markup holds every link the loaded dashboard would show.
let effectsRun = new Set();
const renderReact = (file) => ({
  ...React,
  useEffect(fn, deps) {
    const key = file + JSON.stringify(deps);
    if (!effectsRun.has(key)) {
      effectsRun.add(key);
      fn();
    }
  },
  useState: (init) =>
    React.useState(file.endsWith('admin-dashboard.tsx') && init === false ? true : init),
});
function appLoader(extra = {}, dashboards = false, globals = {}, append = '') {
  const cache = new Map();
  const resolve = (base) =>
    ['', '.ts', '.tsx', '/index.ts', '/index.tsx']
      .map((ext) => base + ext)
      .find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
  function loadFile(file) {
    if (cache.has(file)) return cache.get(file).exports;
    const mod = { exports: {} };
    cache.set(file, mod);
    if (file.endsWith('.json')) {
      mod.exports = { default: JSON.parse(fs.readFileSync(file, 'utf8')) };
      return mod.exports;
    }
    const source = fs.readFileSync(file, 'utf8') + (file === entry ? append : '');
    const code = ts.transpileModule(source, {
      fileName: file,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText;
    vm.runInNewContext(code, {
      exports: mod.exports,
      module: mod,
      process,
      console,
      URL,
      URLSearchParams,
      Headers,
      Request,
      Response,
      AbortController,
      Buffer,
      File,
      FormData,
      crypto,
      ...globals,
      require(name) {
        if (name in extra) return extra[name];
        if (name in stubs) return stubs[name];
        if (name === 'react' && dashboards && file.includes(path.join('components', 'dashboard')))
          return renderReact(file);
        if (name.startsWith('@/')) return loadFile(resolve(path.resolve('src', name.slice(2))));
        if (name.startsWith('.')) return loadFile(resolve(path.resolve(path.dirname(file), name)));
        return requireHost(name);
      },
    });
    return mod.exports;
  }
  let entry = '';
  return (file) => {
    entry = path.resolve(file);
    return loadFile(entry);
  };
}
const ACTORS = ROLES.map((roleId) => ({ id: crypto.randomUUID(), name: 'T-' + roleId, roleId }));
const json = (value) => JSON.parse(JSON.stringify(value));
// Loads the real dashboard data for each role, then renders the dashboard that role gets.
async function dashboards() {
  const app = appLoader({}, true);
  const { dashboardData } = app('src/server/dashboard/service.ts');
  const { adminDashboard, ADMIN_SECTIONS } = app('src/server/dashboard/admin.ts');
  const { moduleFor } = app('src/features/records/types.ts');
  const range = { from: today.slice(0, 8) + '01', to: today };
  const admin = { summary: json(await adminDashboard(new URLSearchParams(range))) };
  for (const section of ADMIN_SECTIONS)
    admin[section] = json(await adminDashboard(new URLSearchParams({ ...range, section })));
  const result = {};
  for (const actor of ACTORS) {
    const data = json(await dashboardData(actor));
    const requested = [];
    const get = (url) => {
      if (url === '/api/dashboard') return { data };
      const section = new URLSearchParams(url.split('?')[1]).get('section');
      if (!url.startsWith('/api/dashboard/admin?')) throw Error('Unexpected Get ' + url);
      requested.push(section ?? 'summary');
      return admin[section ?? 'summary'];
    };
    currentGet = get;
    const page = app(
      actor.roleId === 'ADMIN'
        ? 'src/components/dashboard/admin-dashboard.tsx'
        : 'src/components/dashboard/role-dashboard.tsx',
    ).default;
    effectsRun = new Set();
    const html = renderToStaticMarkup(React.createElement(page));
    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1].replaceAll('&amp;', '&'));
    const activityPages = data.activity.map((row) => moduleFor(row.module).page);
    result[actor.roleId] = { data, hrefs, requested, activityPages, html };
  }
  return result;
}
// Calls the customer API handler as each role, with the customer services stubbed.
async function beginCustomerRequest(roleId) {
  const calls = [];
  const called = (name) => async () => {
    calls.push(name);
    return { ok: true };
  };
  const app = appLoader({
    './service': Object.fromEntries(
      [
        'customerDetail',
        'deleteCustomer',
        'listCustomers',
        'nextCustomerSequence',
        'restoreCustomer',
      ].map((name) => [name, called(name)]),
    ),
    './full': Object.fromEntries(
      [
        'beginCustomerEditRequest',
        'beginCustomerRequest',
        'cancelCustomerRequest',
        'commitCustomerRequest',
        'customerRequestStatus',
        'readCustomerFile',
        'uploadCustomerFile',
      ].map((name) => [name, called(name)]),
    ),
  });
  const { customerHandler } = app('src/server/customers/handler.ts');
  identity = { id: crypto.randomUUID(), name: 'T-' + roleId, userRole: { roleId } };
  const response = await customerHandler(
    new NextRequest('http://localhost/api/customers/requests', {
      method: 'POST',
      headers: {
        origin: 'http://localhost',
        host: 'localhost',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ requestId: crypto.randomUUID(), data: {} }),
    }),
    'begin',
  );
  return { status: response.status, body: await response.json(), calls };
}

// TASK-318 (offline): the real services run against a recording fake database.
async function oneWarehouse() {
  const MAIN_FILTER = 'IN (SELECT id FROM warehouses WHERE code=';
  const ids = Object.fromEntries(
    ['main', 'marketing', 'lot', 'product', 'command', 'other'].map((k) => [
      k,
      crypto.randomUUID(),
    ]),
  );
  const admin = { id: crypto.randomUUID(), name: 'T-ADMIN', roleId: 'ADMIN' };
  const sql = [];
  const writes = [];
  let balanceRows = [];
  const lotRow = {
    id: ids.lot,
    productId: ids.product,
    receiptId: ids.other,
    receivedQuantity: 10,
    totalCost: '100.00',
    manufacturedOn: '2026-01-01',
    expiresOn: '2099-01-01',
    condition: 'ปกติ',
    createdAt: new Date(),
    lotNumber: 'GR-1',
  };
  const tx = {
    async $queryRaw(q) {
      const text = q.sql;
      sql.push(text);
      if (text.includes('FROM warehouses WHERE id='))
        return [
          q.values[0] === ids.main
            ? { id: ids.main, code: 'MAIN' }
            : { id: ids.marketing, code: 'MARKETING' },
        ];
      if (text.startsWith('SELECT id,code,name FROM warehouses'))
        return ['DISPOSAL', 'MAIN', 'MARKETING'].map((code) => ({
          id: code,
          code,
          name: 'N-' + code,
        }));
      if (text.includes('FROM operation_commands')) return [];
      if (text.startsWith('SELECT id FROM products WHERE id=')) return [{ id: ids.product }];
      if (text.includes('FROM inventory_policy'))
        return [{ saleMonths: 1, donationMonths: 6, warningDays: 30 }];
      if (text.startsWith('SELECT quantity,reserved FROM stock_balances'))
        return [{ quantity: 5, reserved: 0 }];
      if (text.startsWith('SELECT id,product_id AS "productId",receipt_id')) return [lotRow];
      if (text.startsWith('SELECT created_at AS "createdAt",purchase_order_line_id'))
        return [{ createdAt: new Date(), lineId: null }];
      if (text.includes('count(*)::int AS total')) return [{ total: 1 }];
      if (text.startsWith('SELECT l.id FROM product_lots')) return [{ id: ids.lot }];
      if (text.startsWith('SELECT l.id AS "lotId"')) return balanceRows;
      if (text.startsWith('SELECT r.id,r.code,r.source'))
        return [{ id: ids.other, code: 'GR-1', source: '', notes: '' }];
      return [];
    },
    async $executeRaw(q) {
      writes.push(q.sql);
      return 1;
    },
    auditEvent: { create: async () => ({}) },
  };
  const db = { $transaction: (fn) => fn(tx) };
  const dbModule = { getPrismaClient: () => db, readWithConnectionRetry: (fn) => fn(db) };
  const app = appLoader({ '@/server/db/prisma': dbModule });
  const ops = app('src/server/operations/service.ts');
  const reports = app('src/server/reports/inventory.ts');
  const rejected = (promise, message, label) =>
    assert.rejects(promise, (e) => e.status === 400 && e.message === message, label);
  const COMMAND = 'โหมดนี้ไม่รองรับการโอน แจก/บริจาค หรือทำลายสินค้า';
  const WAREHOUSE = 'โหมดนี้ใช้ได้เฉพาะคลังสินค้า';
  const body = (action, warehouseId, extra = {}) => ({
    action,
    idempotencyKey: ids.command,
    lotId: ids.lot,
    warehouseId,
    reason: 'test',
    ...extra,
  });
  const receive = (warehouseId) => ({
    action: 'receive',
    idempotencyKey: ids.command,
    code: 'GR-' + (Number(today.slice(0, 4)) + 543) + '-00001',
    lots: [
      {
        productId: ids.product,
        warehouseId,
        quantity: 1,
        totalCost: '1.00',
        manufacturedOn: '2026-01-01',
        expiresOn: '2099-01-01',
      },
    ],
  });
  const correct = (warehouseId) =>
    body('correct', warehouseId, {
      quantity: 11,
      totalCost: '100.00',
      manufacturedOn: '2026-01-01',
      expiresOn: '2099-01-01',
    });
  const balance = (code, quantity, reserved) => ({
    lotId: ids.lot,
    productName: 'T-productName',
    receiptCode: 'GR-1',
    warehouseId: ids[code === 'MAIN' ? 'main' : 'marketing'],
    warehouseName: 'N-' + code,
    warehouseCode: code,
    quantity,
    reserved,
    expiresOn: '2099-01-01',
    condition: 'ปกติ',
    totalCost: '100.00',
    unitCost: '10.00',
  });
  const read = (query) => ops.inventoryRead(admin, new URLSearchParams(query));
  const STOCK_VIEWS = [
    'view=products',
    'view=lots',
    'view=lots&remaining=true',
    'view=receipt-items',
    'view=stock',
    'view=receipts',
    'view=movements',
  ];
  const REPORT_VIEWS = ['summary', 'movements', 'expiry', 'low-stock'];
  const queriesFor = async (run) => {
    sql.length = 0;
    await run();
    return [...sql];
  };

  // Book: the other two warehouse pages do not exist and MAIN is renamed.
  setScope('book');
  const { getAdminPage } = app('src/config/navigation.ts');
  for (const path of ['/products/stock/marketing', '/products/stock/disposal']) {
    for (const role of ROLES) assert.equal(canSeePage(path, role), false, `${role} ${path}`);
    assert.match(rewrite(await call(path)), /\/_out-of-scope$/, path);
  }
  assert.equal(rewrite(await call('/products/stock/main')), '');
  assert.equal(getAdminPage('/products/stock/main').label, 'คลังสินค้า');

  // Book: transfer, give and destroy are refused before the database is touched.
  for (const action of ['transfer', 'give', 'destroy'])
    assert.deepEqual(
      await queriesFor(() =>
        rejected(ops.inventoryWrite(admin, body(action, ids.main)), COMMAND, action),
      ),
      [],
    );
  // Book: another warehouse is refused by every command that names one, with no write of stock.
  for (const [label, request] of [
    ['adjust', body('adjust', ids.marketing, { quantity: 1 })],
    ['condition', body('condition', ids.marketing, { condition: 'ปกติ' })],
    ['correct', correct(ids.marketing)],
    ['receive', receive(ids.marketing)],
  ]) {
    writes.length = 0;
    await rejected(ops.inventoryWrite(admin, request), WAREHOUSE, label);
    // The real transaction rolls back; no stock row may be touched before the check.
    assert.ok(!writes.some((w) => /stock_balances|stock_movements/.test(w)), label);
  }
  writes.length = 0;
  await ops.inventoryWrite(admin, body('adjust', ids.main, { quantity: 1 }));
  assert.ok(
    writes.some((w) => w.includes('UPDATE stock_balances')),
    'MAIN still adjusts',
  );
  writes.length = 0;
  await ops.inventoryWrite(admin, receive(ids.main));
  assert.ok(
    writes.some((w) => w.includes('INSERT INTO stock_balances')),
    'MAIN still receives',
  );

  // Book: reads refuse other warehouses and count MAIN only.
  for (const query of ['view=products&warehouseCode=MARKETING', 'view=lots&warehouseCode=DISPOSAL'])
    await rejected(read(query), WAREHOUSE, query);
  await rejected(read('view=stock&warehouseId=' + ids.marketing), WAREHOUSE, 'warehouseId');
  for (const view of REPORT_VIEWS)
    await rejected(
      reports.inventoryReport(admin, view, new URLSearchParams('warehouseCode=DISPOSAL')),
      WAREHOUSE,
      view,
    );
  balanceRows = [balance('MAIN', 4, 1), balance('MARKETING', 6, 0)];
  // The SQL condition each view counts MAIN with (lot views filter the rows: checked below).
  for (const [query, condition] of [
    ['view=products', 'WHERE w.code=? GROUP BY'],
    ['view=lots&remaining=true', 'AND wh.code=?'],
    ['view=stock', MAIN_FILTER],
    ['view=receipts', MAIN_FILTER],
    ['view=movements', MAIN_FILTER],
  ])
    assert.ok(
      (await queriesFor(() => read(query))).some((t) => t.includes(condition)),
      'MAIN only ' + query,
    );
  for (const [view, condition] of [
    ['summary', MAIN_FILTER],
    ['low-stock', MAIN_FILTER],
    ['movements', 'w.code=?'],
    ['expiry', 'w.code=?'],
  ])
    assert.ok(
      (await queriesFor(() => reports.inventoryReport(admin, view, new URLSearchParams()))).some(
        (t) => t.includes(condition),
      ),
      'MAIN only report ' + view,
    );
  let [row] = (await read('view=lots')).data;
  assert.deepEqual([row.quantity, row.reserved, row.available, row.balances.length], [4, 1, 3, 1]);
  // A lot with nothing in MAIN stays listed with 0 and no warehouse.
  balanceRows = [balance('MARKETING', 6, 0)];
  [row] = (await read('view=receipt-items')).data;
  assert.deepEqual(
    [row.productName, row.quantity, row.balances.length, row.warehouseName],
    ['T-productName', 0, 0, ''],
  );
  const offered = (await read('view=options')).data.warehouses;
  assert.deepEqual(json(offered), [{ id: 'MAIN', code: 'MAIN', name: 'คลังสินค้า' }]);

  // Full system: the same requests keep the three warehouses.
  setScope(undefined);
  assert.equal(getAdminPage('/products/stock/main').label, 'คลังหลัก');
  for (const path of ['/products/stock/marketing', '/products/stock/disposal'])
    assert.equal(rewrite(await call(path)), '', path);
  for (const query of STOCK_VIEWS)
    assert.ok(
      !(await queriesFor(() => read(query))).some(
        (t) => t.includes(MAIN_FILTER) || /WHERE w\.code=\? GROUP BY|AND wh\.code=\?/.test(t),
      ),
      'full ' + query,
    );
  for (const view of REPORT_VIEWS)
    assert.ok(
      !(await queriesFor(() => reports.inventoryReport(admin, view, new URLSearchParams()))).some(
        (t) => t.includes(MAIN_FILTER),
      ),
      'full report ' + view,
    );
  balanceRows = [balance('MAIN', 4, 1), balance('MARKETING', 6, 0)];
  [row] = (await read('view=lots')).data;
  assert.deepEqual([row.quantity, row.balances.length], [10, 2]);
  assert.equal((await read('view=options')).data.warehouses.length, 3);
  writes.length = 0;
  await ops.inventoryWrite(admin, body('adjust', ids.marketing, { quantity: 1 }));
  assert.ok(
    writes.some((w) => w.includes('UPDATE stock_balances')),
    'full adjusts marketing',
  );
  await rejected(
    ops.inventoryWrite(
      admin,
      body('transfer', ids.main, { targetWarehouseId: ids.main, quantity: 1 }),
    ),
    'คลังปลายทางต้องต่างจากต้นทาง',
    'full transfer keeps its own rules',
  );

  // Product and warehouse APIs.
  const MARKETING = { id: ids.marketing, code: 'MARKETING', name: 'N-MARKETING' };
  const all = [{ id: ids.main, code: 'MAIN', name: 'คลังหลัก' }, MARKETING];
  const found = async () => ({});
  const where = [];
  const masterDb = {
    productCategory: { findMany: async () => [], findUnique: found },
    dosageForm: { findMany: async () => [], findUnique: found },
    drug: { findMany: async () => [], findUnique: found },
    warehouse: {
      findMany: async (args) => {
        where.push(args?.where);
        return all;
      },
      count: async () => 1,
      findUnique: async () => MARKETING,
    },
    $queryRaw: async () => [],
  };
  masterDb.$transaction = (fn) => fn(masterDb);
  const masterApp = appLoader({
    '@/server/db/prisma': {
      getPrismaClient: () => masterDb,
      readWithConnectionRetry: (fn) => fn(masterDb),
    },
  });
  const products = masterApp('src/server/products/service.ts');
  const listRoute = masterApp('src/app/api/warehouses/route.ts');
  const oneRoute = masterApp('src/app/api/warehouses/[id]/route.ts');
  const getOne = () =>
    oneRoute.GET(new Request('http://localhost'), {
      params: Promise.resolve({ id: ids.marketing }),
    });
  const product = {
    name: 'p',
    categoryId: ids.other,
    dosageFormId: ids.other,
    drugId: ids.other,
    defaultWarehouseId: ids.marketing,
    unit: 'u',
    salePrice: '1.00',
    status: 'ACTIVE',
  };
  setScope('book');
  assert.deepEqual(json((await products.productMasters()).warehouses.map((w) => w.code)), ['MAIN']);
  await rejected(products.createProduct(product, admin.id), WAREHOUSE, 'createProduct');
  where.length = 0;
  const listed = await (await listRoute.GET(new Request('http://localhost/api/warehouses'))).json();
  assert.equal(where[0].code, 'MAIN');
  assert.ok(listed.data.every((w) => w.name === 'คลังสินค้า'));
  assert.equal((await getOne()).status, 404);
  setScope(undefined);
  assert.equal((await products.productMasters()).warehouses.length, 2);
  where.length = 0;
  await listRoute.GET(new Request('http://localhost/api/warehouses'));
  assert.equal(where[0].code, undefined);
  assert.equal((await getOne()).status, 200);

  oneWarehouseScreens(ids);
}

// A screen once its data arrived (Get answered synchronously, effects run once).
const thenable = (value) => {
  const chain = {
    then(ok) {
      ok(value);
      return chain;
    },
    catch: () => chain,
    finally(done) {
      done();
      return chain;
    },
  };
  return chain;
};
const silent = { then: () => silent, catch: () => silent, finally: () => silent };
function renderPage(file, props, { get, append, open, search = '', id } = {}) {
  const run = new Set();
  let first = true;
  const app = appLoader(
    {
      react: {
        ...React,
        useEffect(fn, deps) {
          const key = fn.toString() + JSON.stringify(deps);
          if (!run.has(key)) {
            run.add(key);
            fn();
          }
        },
        // open: the first state of the lot list is "is it expanded".
        useState: (init) => {
          const value = open && first && init === false ? true : init;
          first = false;
          return React.useState(value);
        },
      },
      'next/navigation': {
        useRouter: () => ({ push() {}, refresh() {} }),
        useParams: () => ({ id }),
        notFound() {
          throw Error('notFound');
        },
      },
      '@/service/http': {
        Get: (url) => {
          const value = get?.(url);
          return value === undefined ? silent : thenable(value);
        },
        Post: () => silent,
        HttpError: class extends Error {},
      },
      '@/components/ui/route-data': {
        useRouteData: () => ({ isAdmin: true, actorId: 'a' }),
      },
    },
    false,
    { setTimeout: (fn) => (fn(), 0), clearTimeout() {}, window: { location: { search } } },
    append,
  );
  const page = app(file);
  return renderToStaticMarkup(React.createElement(append ? page.__tested : page.default, props));
}

// TASK-318: what each screen renders once its data arrived, in both modes.
function oneWarehouseScreens(ids) {
  const lot = (balances) => ({
    id: ids.lot,
    receiptCode: 'GR-1',
    productCode: 'P1',
    productName: 'T-product',
    unit: 'box',
    createdAt: new Date().toISOString(),
    manufacturedOn: '2026-01-01',
    expiresOn: '2099-01-01',
    receivedQuantity: 10,
    quantity: 4,
    balances,
  });
  const MAIN_BALANCE = {
    id: 'b1',
    warehouseId: ids.main,
    warehouseCode: 'MAIN',
    warehouseName: 'N-MAIN',
    quantity: 4,
    unit: 'box',
  };
  const render = (file, props, options) => renderPage(file, props, { ...options, id: ids.lot });
  const headers = (html) =>
    [...html.matchAll(/<th[^>]*>(.*?)<\/th>/g)].map((m) => m[1].replace(/<[^>]+>/g, ''));
  const WAREHOUSE_HEADERS = ['คลัง', 'คลังหลัก', 'คลังการตลาด', 'คลังรอทำลาย', 'คงเหลือแยกคลัง'];

  for (const scope of ['book', undefined]) {
    setScope(scope);
    const book = scope === 'book';
    // Inventory reports: the CSV uses the same columns as the table.
    for (const view of ['summary', 'movements', 'expiry', 'low-stock']) {
      const html = render('src/components/reports/inventory-report.tsx', { view });
      const shown = headers(html).filter((h) => WAREHOUSE_HEADERS.includes(h));
      assert.equal(shown.length === 0, book, `${scope} report ${view} columns ${shown}`);
      assert.equal(
        html.includes('คลังการตลาด'),
        !book,
        `${scope} report ${view} warehouse filter or column`,
      );
    }
    // Receive form: no warehouse field.
    const form = render(
      'src/app/products/stock/create/page.tsx',
      {},
      {
        get: () => ({
          data: {
            products: [],
            warehouses: [{ id: ids.main, code: 'MAIN', name: 'คลังสินค้า' }],
            openLines: [],
            actor: {},
            nextReceiptCode: 'GR-2569-00001',
          },
        }),
      },
    );
    assert.ok(form.includes('จำนวนรับเข้า'), scope + ' receive form rendered');
    assert.equal(form.includes('คลังปลายทาง'), !book, scope + ' receive warehouse field');
    // Receive form: no purchase order field, and a purchase order in the URL is not applied,
    // so no purchaseOrderLineId is sent (the field's value stays empty).
    const line = {
      id: ids.other,
      purchaseOrderCode: 'PO-T',
      productId: ids.product,
      productName: 'T-ordered-product',
      unit: 'box',
      quantity: 10,
      received: 3,
      remaining: 7,
      unitCost: '5.00',
      discount: '0',
    };
    const fromOrder = render(
      'src/app/products/stock/create/page.tsx',
      {},
      {
        search: '?purchaseOrderLineId=' + ids.other,
        get: () => ({
          data: {
            products: [{ id: ids.product, code: 'P1', name: 'T-ordered-product', unit: 'box' }],
            warehouses: [{ id: ids.main, code: 'MAIN', name: 'คลังสินค้า' }],
            openLines: [line],
            actor: {},
            nextReceiptCode: 'GR-2569-00001',
          },
        }),
      },
    );
    assert.equal(fromOrder.includes('ใบสั่งซื้อ'), !book, scope + ' purchase order field');
    assert.equal(fromOrder.includes('PO-T'), !book, scope + ' purchase order choices');
    // Full system fills the quantity still to receive (7) and its cost (35.00) from the order.
    for (const filled of ['value="7"', 'value="35.00"'])
      assert.equal(fromOrder.includes(filled), !book, `${scope} order prefill ${filled}`);
    // Receipt detail: no split per warehouse.
    const receipt = render(
      'src/app/products/stock/receipts/[id]/page.tsx',
      {},
      {
        get: () => ({ data: [lot([MAIN_BALANCE])], capabilities: { canCorrectReceipt: true } }),
      },
    );
    assert.ok(receipt.includes('ข้อมูลสินค้าที่เติม'), scope + ' receipt rendered');
    assert.equal(receipt.includes('คงเหลือแยกคลัง'), !book, scope + ' receipt split');
    assert.ok(!receipt.includes('ใบสั่งซื้อ'), scope + ' receipt has no purchase order field');
    assert.ok(!receipt.includes('อยู่นอกคลังสินค้า'));
    // Product lots: no warehouse tabs or column.
    const lots = render(
      'src/app/products/[id]/page.tsx',
      { productId: ids.product, currentOnly: true },
      {
        get: () => ({ data: [lot([MAIN_BALANCE])], pagination: { total: 1 } }),
        append: '\nexport const __tested = LotHistory;',
      },
    );
    assert.ok(lots.includes('GR-1'), scope + ' lots rendered');
    for (const text of ['ล็อตคงเหลือแยกคลัง', 'คงเหลือแยกคลัง', 'คลังการตลาด', 'N-MAIN: 4'])
      assert.equal(lots.includes(text), !book, `${scope} lots ${text}`);
    const history = render(
      'src/app/products/[id]/page.tsx',
      { productId: ids.product },
      {
        get: () => ({ data: [lot([MAIN_BALANCE])], pagination: { total: 1 } }),
        append: '\nexport const __tested = LotHistory;',
        open: true,
      },
    );
    assert.ok(history.includes('GR-1'), scope + ' history rendered');
    assert.equal(headers(history).includes('สถานะ'), !book, scope + ' destroyed column');
    // A lot whose receipt page is hidden keeps its code but has no link.
    const unlinked = render(
      'src/app/products/[id]/page.tsx',
      { productId: ids.product, currentOnly: true },
      {
        get: () => ({
          data: [{ ...lot([MAIN_BALANCE]), receiptHidden: true }],
          pagination: { total: 1 },
        }),
        append: '\nexport const __tested = LotHistory;',
      },
    );
    assert.ok(unlinked.includes('GR-1'), scope + ' hidden receipt keeps its code');
    assert.ok(!unlinked.includes('/products/stock/receipts/'), scope + ' hidden receipt link');
    assert.ok(lots.includes('/products/stock/receipts/'), scope + ' receipt link');
  }
}

// TASK-321: who may start or approve a document, at the server (stubbed database).
async function documentRights(book) {
  const app = appLoader();
  const { quoteWrite } = app('src/server/quotes/service.ts');
  const { orderWrite } = app('src/server/operations/service.ts');
  const actor = (roleId) => ({ id: crypto.randomUUID(), name: 'T-' + roleId, roleId });
  // 403 = refused by role; anything else means the role passed and the stub database answered.
  const refused = async (run) => {
    try {
      await run();
      return false;
    } catch (error) {
      return error.status === 403;
    }
  };
  const id = crypto.randomUUID();
  const body = (action) => ({ action, idempotencyKey: crypto.randomUUID(), reason: 'test' });
  const startsSale = {
    quoteCreate: (role) => () => quoteWrite(actor(role), body()),
    quoteConvert: (role) => () => quoteWrite(actor(role), body('convert'), id),
    orderCreate: (role) => () => orderWrite(actor(role), body()),
  };
  for (const [label, run] of Object.entries(startsSale)) {
    assert.equal(await refused(run('ADMIN')), book, `${book} ADMIN ${label}`);
    for (const role of ['SALES', 'SUPERVISOR'])
      assert.equal(await refused(run(role)), false, `${book} ${role} ${label}`);
  }
  assert.equal(await refused(() => orderWrite(actor('ADMIN'), body('complete'), id)), false);
  // Orders are approved by MANAGER only; quotations by MANAGER and CEO.
  for (const role of ROLES) {
    assert.equal(
      await refused(() => orderWrite(actor(role), body('approve'), id)),
      role !== 'MANAGER',
      `${book} ${role} approves an order`,
    );
    assert.equal(
      await refused(() => quoteWrite(actor(role), body('approve'), id)),
      !['MANAGER', 'CEO'].includes(role),
      `${book} ${role} approves a quotation`,
    );
  }
}

// TASK-321: create pages, menus, convert button, report types and cost rows on screen.
function bookAdjustmentScreens(book) {
  const id = crypto.randomUUID();
  const options = (roleId) => ({
    data: {
      products: [],
      customers: [],
      warehouses: [],
      users: [],
      actor: { id: 'a', roleId, name: 'A' },
      policy: { saleMonths: 0, donationMonths: 0, warningDays: 0 },
    },
  });
  const answer = (roleId, row) => (url) =>
    url.startsWith('/api/inventory?view=options') ? options(roleId) : row && { data: row };
  for (const [kind, name] of [
    ['quotes', 'ใบเสนอราคา'],
    ['orders', 'ออเดอร์'],
  ]) {
    for (const role of ['ADMIN', 'SALES', 'CEO']) {
      const html = renderPage(`src/app/${kind}/create/page.tsx`, {}, { get: answer(role) });
      const denied = role === 'CEO' || (role === 'ADMIN' && book);
      assert.equal(html.includes('บัญชีนี้ไม่มีสิทธิ์สร้าง' + name), denied, `${role} ${kind}`);
      assert.equal(canSeePage(`/${kind}/create`, role), !denied, `${role} /${kind}/create`);
      const menu = renderToStaticMarkup(
        React.createElement(
          appLoader({ 'next/navigation': { usePathname: () => '/' + kind } })(
            'src/components/layout/sales-document-secondary-sidebar.tsx',
          ).default,
          { parentHref: '/' + kind, roleId: role },
        ),
      );
      assert.equal(menu.includes(`href="/${kind}/create"`), !denied, `${role} ${kind} menu`);
    }
  }
  // An approved quotation: ADMIN has no convert button in the book, the seller keeps it.
  const quote = {
    id,
    code: 'QT-T',
    status: 'อนุมัติ',
    displayStatus: 'อนุมัติ',
    workflowManaged: true,
    orderId: null,
    createdById: 'a',
    validUntil: '2099-01-01',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    amount: '10.00',
    billDiscount: '0',
    lines: [],
  };
  for (const role of ['ADMIN', 'SALES']) {
    const html = renderPage('src/app/quotes/[id]/page.tsx', {}, { id, get: answer(role, quote) });
    assert.ok(html.includes('QT-T'), 'quote detail rendered');
    assert.equal(
      />\s*สร้างออเดอร์\s*<\/button>/.test(html),
      !(book && role === 'ADMIN'),
      `${book} ${role} convert button`,
    );
  }
  const order = {
    ...quote,
    code: 'SO-T',
    status: 'อนุมัติ',
    costAmount: '6.00',
    grossProfit: '4.00',
  };
  const detail = renderPage(
    'src/app/orders/[id]/page.tsx',
    {},
    { id, get: answer('ADMIN', order) },
  );
  assert.ok(detail.includes('จัดของและตัดคลัง'), 'ADMIN still completes the order');
  for (const text of ['ต้นทุนที่จ่าย', 'ผลต่างยอดขายกับต้นทุน'])
    assert.equal(detail.includes(text), !book, `${book} order ${text}`);
  const movements = renderPage('src/components/reports/inventory-report.tsx', {
    view: 'movements',
  });
  const types = [...movements.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((m) => m[1]);
  for (const kind of ['รับเข้า', 'แก้รับเข้า', 'ขาย', 'ปรับยอด'])
    assert.ok(types.includes(kind), `${book} type ${kind}`);
  for (const kind of ['โอนออก', 'โอนเข้า', 'ทำลายแล้ว'])
    assert.equal(types.includes(kind), !book, `${book} type ${kind}`);
}

// TASK-321: GET /api/dashboard as the browser calls it, through the route handler.
async function dashboardRoute(book) {
  const { GET } = appLoader()('src/app/api/dashboard/route.ts');
  for (const roleId of ['CEO', 'MANAGER']) {
    identity = { id: crypto.randomUUID(), name: 'T-' + roleId, userRole: { roleId } };
    const response = await GET(new NextRequest('http://localhost/api/dashboard'));
    assert.equal(response.status, 200);
    const keys = (await response.json()).data.tasks.map((task) => task.key);
    assert.equal(keys.includes('ordersPending'), !(book && roleId === 'CEO'), `${book} ${roleId}`);
  }
}

// TASK-321: cost of goods and profit in the sales report: API data, SQL, screen and CSV columns.
async function salesReportCost(book) {
  const statements = [];
  const tx = {
    async $queryRaw(sql) {
      statements.push(sql.sql);
      if (sql.sql.startsWith('SELECT count(*)::int AS total')) return [{ total: 1 }];
      const row = { soldOn: today, orders: 1, quantity: 1, total: '107.00', net: '100.00' };
      return [/AS profit/.test(sql.sql) ? { ...row, cost: '60.00', profit: '40.00' } : row];
    },
  };
  const db = { $transaction: (fn) => fn(tx) };
  const { salesReport, SALES_REPORT_VIEWS } = appLoader({
    '@/server/db/prisma': { getPrismaClient: () => db },
  })('src/server/reports/sales.ts');
  for (const view of SALES_REPORT_VIEWS)
    for (const roleId of ROLES) {
      const label = `${book} ${view} ${roleId}`;
      const shows = !book && ['ADMIN', 'ACCOUNTING_CFO'].includes(roleId);
      statements.length = 0;
      const result = json(
        await salesReport({ id: crypto.randomUUID(), roleId }, view, new URLSearchParams()),
      );
      assert.equal(result.seesCost, shows, label);
      for (const data of [result.summary, result.data[0]])
        assert.deepEqual(['cost' in data, 'profit' in data], [shows, shows], label);
      assert.equal(
        statements.some((s) => /AS (cost|profit)\b/.test(s.split(' FROM (')[0])),
        shows,
        label,
      );
      // The CSV exports the same columns as the table.
      if (roleId !== 'ADMIN') continue;
      const html = renderPage(
        'src/components/reports/sales-report.tsx',
        { view },
        { get: () => result },
      );
      assert.ok(html.includes('ยอดขาย') || html.includes('ยอดรวม'), label);
      for (const text of ['ต้นทุนขาย', 'กำไรขั้นต้น'])
        assert.equal(html.includes(text), shows, `${label} ${text}`);
    }
}

// TASK-321: what the dashboards say.
function bookAdjustmentDashboards(boards, book) {
  const keys = (role) => boards[role].data.tasks.map((task) => task.key);
  assert.equal(keys('CEO').includes('ordersPending'), !book, 'CEO pending orders');
  assert.ok(keys('CEO').includes('quotes'), 'CEO keeps the quotation approvals');
  assert.ok(keys('MANAGER').includes('ordersPending'), 'MANAGER keeps the order approvals');
  const { html } = boards.ADMIN;
  assert.equal(html.includes('จัดซื้อและคลัง'), !book, 'stock section title');
  assert.equal(html.includes('ใบสั่งซื้อ คงเหลือ อายุล็อต และการตรวจนับ'), !book);
  assert.equal(html.includes('คงเหลือและอายุล็อต'), book);
  for (const text of ['กำไรขั้นต้น', 'ต้นทุนขาย'])
    assert.equal(html.includes(text), !book, `${book} ADMIN dashboard ${text}`);
  assert.ok(html.includes('มูลค่าคงคลัง (ต้นทุน)'), 'stock value stays');
}

const visibleMatrix = () =>
  ROLES.flatMap((role) =>
    ADMIN_PAGES.map((page) => `${role} ${page.href} ${canSeePage(page.href, role)}`),
  );

try {
  // ---- Unset: nothing is hidden and nothing changes.
  setScope(undefined);
  const full = visibleMatrix();
  for (const href of [...BOOK_HIDDEN_PAGES, ...BOOK_HIDDEN_APIS, '/api/promotions'])
    assert.equal(hiddenByScope(href), false, `unset ${href}`);
  assert.equal(roleSelectable('ACCOUNTING_CFO'), true);
  assert.equal(canSeePage('/billing', 'ACCOUNTING_CFO'), true);
  assert.equal(canSeePage('/customers/create', 'SALES'), true);
  assert.equal(canSeePage('/customers/create', 'SUPERVISOR'), true);
  const unsetApi = await call('/api/billing');
  assert.notEqual(unsetApi.status, 404);
  assert.equal(rewrite(await call('/billing')), '');
  const unsetSections = load('src/server/dashboard/sections.ts').dashboardSections('ADMIN');
  assert.equal(
    unsetSections.finance && unsetSections.purchases && unsetSections.customerRequests,
    true,
  );
  setScope('');
  assert.deepEqual(visibleMatrix(), full, 'PROJECT_SCOPE= (empty) behaves like unset');
  setScope('something-else');
  assert.deepEqual(visibleMatrix(), full, 'unknown PROJECT_SCOPE behaves like unset');

  // ---- Book: menus and pages.
  setScope('book');
  const outside = ADMIN_PAGES.filter((page) =>
    BOOK_HIDDEN_PAGES.some((p) => page.href === p || page.href.startsWith(p + '/')),
  ).map((page) => page.href);
  for (const href of [
    '/billing',
    '/billing/create',
    '/purchases',
    '/purchases/create',
    '/expenses',
    '/expenses/create',
    '/promotions',
    '/promotions/create',
    '/stock-counts',
    '/stock-counts/create',
    '/reports/inventory/counts',
    '/reports/finance',
    '/reports/finance/aging',
    '/customers/requests',
    '/customers/dashboard',
    '/customers/dashboard/create',
    '/audit-logs',
  ]) {
    assert.ok(hiddenByScope(href), href);
    for (const role of ROLES) assert.equal(canSeePage(href, role), false, `${role} ${href}`);
  }
  assert.ok(hiddenByScope('/billing?status=x') && hiddenByScope('/billing/123'));
  for (const role of ROLES) {
    const menu = ADMIN_PAGES.filter((p) => canSeePage(p.href, role)).map((p) => p.href);
    assert.ok(!menu.some((href) => outside.includes(href)), role + ' menu');
  }
  for (const href of [
    '/',
    '/quotes',
    '/orders',
    '/customers',
    '/customers/create',
    '/products',
    '/products/stock',
    '/reports/sales/summary',
    '/reports/inventory/summary',
    '/users',
    '/settings/product-options',
  ])
    assert.equal(canSeePage(href, 'ADMIN'), true, 'ADMIN ' + href);
  // Customers: only Admin creates/edits/deletes; others read.
  for (const role of ['SALES', 'SUPERVISOR', 'MANAGER', 'CEO'])
    assert.equal(canSeePage('/customers/create', role), false, role);
  for (const role of ROLES) assert.equal(canSeePage('/customers', role), true, role);
  // Sellers still sell.
  for (const role of ['SALES', 'SUPERVISOR'])
    for (const href of ['/quotes/create', '/orders/create'])
      assert.equal(canSeePage(href, role), true, role + href);

  // ---- Book: APIs.
  for (const api of [
    '/api/billing',
    '/api/purchases/1',
    '/api/expenses',
    '/api/stock-counts',
    '/api/reports/finance/aging',
    '/api/reports/inventory/counts',
    '/api/customer-requests',
    '/api/customer-follow-ups/1',
  ])
    assert.ok(hiddenByScope(api), api);
  // TASK-317: promotions do not exist in the book: list, one promotion and the form preview.
  for (const api of ['/api/promotions', '/api/promotions/1', '/api/promotion-preview'])
    assert.equal(hiddenByScope(api), true, api);
  // Still open: Admin's customer create flow, sales/inventory reports, quotes, orders, users.
  for (const api of [
    '/api/customers',
    '/api/customers/requests',
    '/api/reports/sales/summary',
    '/api/reports/inventory/summary',
    '/api/quotes',
    '/api/orders',
    '/api/users',
    '/api/dashboard',
  ]) {
    assert.equal(hiddenByScope(api), false, api);
  }

  // ---- Book: the proxy enforces it (404 JSON for APIs, not-found rewrite for pages).
  for (const [url, method] of [
    ['/api/billing', 'GET'],
    ['/api/expenses', 'POST'],
    ['/api/promotions', 'GET'],
    ['/api/promotions?status=ใช้งาน&limit=100', 'GET'],
    ['/api/promotions', 'POST'],
    ['/api/promotions/1', 'GET'],
    ['/api/promotions/1', 'PATCH'],
    ['/api/promotions/1', 'DELETE'],
    ['/api/promotion-preview', 'POST'],
    ['/api/customer-follow-ups', 'GET'],
  ]) {
    const response = await call(url, method);
    assert.equal(response.status, 404, `${method} ${url}`);
    assert.equal((await response.json()).error, 'ไม่พบข้อมูล');
  }
  for (const url of [
    '/billing',
    '/purchases/create',
    '/stock-counts',
    '/reports/finance',
    '/promotions',
  ])
    assert.match(rewrite(await call(url)), /\/_out-of-scope$/, url);
  assert.equal(rewrite(await call('/quotes')), '');
  assert.notEqual((await call('/api/quotes')).status, 404);
  assert.ok(!fs.existsSync('src/app/_out-of-scope'), 'rewrite target must stay unmatched');

  // ---- Book: users, dashboard sections, report menus.
  assert.equal(roleSelectable('ACCOUNTING_CFO'), false);
  for (const role of ROLES.filter((r) => r !== 'ACCOUNTING_CFO')) assert.ok(roleSelectable(role));
  const choices = load('src/app/users/user-ui.ts')
    .selectableRoles()
    .map(([id]) => id);
  assert.deepEqual([...choices], ['ADMIN', 'SALES', 'SUPERVISOR', 'MANAGER', 'CEO']);
  assert.equal(canSeePage('/users/create', 'ADMIN'), true);
  const sections = load('src/server/dashboard/sections.ts');
  for (const role of ROLES) {
    const s = sections.dashboardSections(role);
    assert.ok(!s.finance && !s.purchases && !s.customerRequests, role);
  }
  assert.equal(sections.dashboardSections('ADMIN').inventory, true);

  // ---- Book: dashboards have no finance/purchases/customer-request section and no hidden link.
  const bookBoards = await dashboards();
  for (const role of ROLES) {
    const { data, hrefs, requested, activityPages, html } = bookBoards[role];
    // TASK-317: no promotion or gift card/table anywhere on a book dashboard.
    assert.ok(!/โปรโมชัน|ของแถม/.test(html), role + ' dashboard shows a promotion/gift figure');
    assert.equal(data.finance, null, role + ' finance');
    for (const task of data.tasks)
      assert.ok(!hiddenByScope(task.href), `${role} task ${task.href}`);
    for (const page of activityPages) assert.ok(!hiddenByScope(page), `${role} activity ${page}`);
    assert.ok(hrefs.includes('/orders'), role + ' dashboard rendered');
    for (const href of hrefs) assert.ok(!hiddenByScope(href), `${role} dashboard links ${href}`);
    assert.ok(!/คลังหลัก|คลังการตลาด|คลังรอทำลาย|ทุกคลัง/.test(html), role + ' warehouse split');
    assert.ok(!/<th[^>]*>(?:<[^>]+>)*คลัง</.test(html), role + ' warehouse column');
    if (role === 'ADMIN') {
      assert.ok(html.includes('คลังสินค้า'), 'the only warehouse card');
      assert.deepEqual(requested, ['summary', 'sales', 'stock', 'customers', 'products', 'system']);
      assert.ok(!requested.includes('finance'));
    } else assert.deepEqual(requested, []);
  }

  // ---- TASK-321 (book).
  bookAdjustmentDashboards(bookBoards, true);
  await documentRights(true);
  await dashboardRoute(true);
  await salesReportCost(true);
  bookAdjustmentScreens(true);

  // ---- Book: only Admin starts a customer request.
  for (const role of ['SALES', 'SUPERVISOR', 'MANAGER']) {
    const { status, body, calls } = await beginCustomerRequest(role);
    assert.equal(status, 403, role + ' begin');
    assert.equal(body.error, 'ไม่มีสิทธิ์จัดการข้อมูลลูกค้า');
    assert.deepEqual(calls, [], role + ' must not reach the service');
  }
  const adminBegin = await beginCustomerRequest('ADMIN');
  assert.equal(adminBegin.status, 201);
  assert.deepEqual(adminBegin.calls, ['beginCustomerRequest']);

  setScope(undefined);
  // Unset scope: the same checks see the hidden modules, so the book checks above can fail.
  const fullBoards = await dashboards();
  const outsideBook = (href) =>
    BOOK_HIDDEN_PAGES.some(
      (p) => href === p || href.startsWith(p + '/') || href.startsWith(p + '?'),
    );
  for (const role of ROLES)
    assert.ok(fullBoards[role].hrefs.some(outsideBook), 'full ' + role + ' links outside the book');
  assert.ok(fullBoards.ADMIN.requested.includes('finance'));
  assert.ok(fullBoards.ADMIN.data.finance);
  assert.ok(fullBoards.ADMIN.html.includes('ของแถมที่ให้'), 'full admin keeps the gift card');
  assert.ok(fullBoards.ADMIN.html.includes('ทุกคลัง'), 'full admin keeps the all-warehouse hint');
  assert.ok(/<th[^>]*>(?:<[^>]+>)*คลัง</.test(fullBoards.ADMIN.html), 'full warehouse column');
  assert.ok(fullBoards.ADMIN.html.includes('โปรโมชันใช้งาน'), 'full admin keeps promotion card');
  // ---- TASK-321: the full system is unchanged.
  bookAdjustmentDashboards(fullBoards, false);
  await documentRights(false);
  await dashboardRoute(false);
  await salesReportCost(false);
  bookAdjustmentScreens(false);
  for (const role of ['SALES', 'SUPERVISOR', 'MANAGER']) {
    const { status, calls } = await beginCustomerRequest(role);
    assert.equal(status, 201, 'full ' + role + ' begin');
    assert.deepEqual(calls, ['beginCustomerRequest']);
  }
  assert.deepEqual(
    [
      ...load('src/app/users/user-ui.ts')
        .selectableRoles()
        .map(([id]) => id),
    ],
    ROLES,
  );
  // ---- TASK-317: quotation/order forms, totals and write guards.
  const FORM_PROPS = {
    kind: 'quote',
    options: {
      products: [],
      customers: [],
      warehouses: [],
      users: [],
      actor: { id: 'a', roleId: 'ADMIN', name: 'A' },
      policy: { saleMonths: 0, donationMonths: 0, warningDays: 0 },
    },
    busy: false,
    error: '',
    submitLabel: 'บันทึก',
    onSubmit() {},
    onCancel() {},
  };
  function renderForm(initial) {
    const requests = [];
    const pending = { then: () => ({ catch() {} }) };
    const app = appLoader({
      '@/service/http': {
        Get: (url) => (requests.push('GET ' + url), pending),
        Post: (url) => (requests.push('POST ' + url), pending),
        HttpError: class extends Error {},
      },
      react: { ...React, useEffect: (fn) => void fn() },
    });
    const Form = app('src/components/sales/document-form.tsx').default;
    const html = renderToStaticMarkup(React.createElement(Form, { ...FORM_PROPS, initial }));
    return { html, requests };
  }
  const withPromotion = {
    code: 'QT-1',
    customerId: '',
    notes: '',
    promotionId: crypto.randomUUID(),
    lines: [{ productId: '', quantity: '1', discount: '0' }],
  };
  const renderTotals = (billDiscount, showBill) => {
    const { Totals } = appLoader()('src/components/sales/document-ui.tsx');
    return renderToStaticMarkup(
      React.createElement(Totals, {
        lines: [{ quantity: 1, unitPrice: 1000, discount: 0 }],
        billDiscount,
        showBill,
      }),
    );
  };
  const promotionGuards = () => appLoader()('src/server/promotions/apply.ts');

  setScope(undefined);
  {
    const { html, requests } = renderForm(withPromotion);
    assert.ok(html.includes('โปรโมชันที่ใช้'), 'full form has the promotion section');
    assert.ok(
      requests.some((r) => r.startsWith('GET /api/promotions')),
      'full form loads promotions',
    );
    assert.ok(renderTotals(0, true).includes('ส่วนลดท้ายบิล (โปรโมชัน)'), 'full totals unchanged');
    assert.ok(!renderTotals(0, true).includes('-0.00'), 'zero discounts have no minus sign');
    assert.ok(renderTotals('75.00', false).includes('-75.00'), 'a real discount keeps it');
    const { promotionIdOf, assertEditableInBookScope } = promotionGuards();
    const some = crypto.randomUUID();
    assert.equal(promotionIdOf(some), some);
    assert.equal(promotionIdOf(''), null);
    assert.doesNotThrow(() => assertEditableInBookScope(some));
  }

  setScope('book');
  {
    for (const initial of [undefined, withPromotion]) {
      const { html, requests } = renderForm(initial);
      assert.ok(!html.includes('โปรโมชัน'), 'book form has no promotion section');
      assert.deepEqual(
        requests.filter((r) => /promotion/.test(r)),
        [],
        'book form must not call the promotion APIs',
      );
    }
    // Detail totals: bill discount only when above 0, never named as a promotion.
    assert.ok(!renderTotals(0, true).includes('ส่วนลดท้ายบิล'), 'no row at 0');
    const shown = renderTotals('75.00', false);
    assert.ok(shown.includes('ส่วนลดท้ายบิล') && !shown.includes('โปรโมชัน'), 'row above 0');
    assert.ok(!renderTotals(0, false).includes('-0.00'), 'zero discounts have no minus sign');
    const { promotionIdOf, assertEditableInBookScope } = promotionGuards();
    for (const empty of [undefined, null, ''])
      assert.equal(promotionIdOf(empty), null, 'empty promotion is allowed');
    for (const sent of [crypto.randomUUID(), 'x'])
      assert.throws(
        () => promotionIdOf(sent),
        (error) => error.status === 400 && error.message === 'โหมดนี้ไม่รองรับโปรโมชัน',
      );
    assert.throws(
      () => assertEditableInBookScope(crypto.randomUUID()),
      (error) =>
        error.status === 409 && error.message === 'เอกสารนี้ใช้โปรโมชัน แก้ไขได้ในโหมดปกติเท่านั้น',
    );
    assert.doesNotThrow(() => assertEditableInBookScope(null));
  }
  setScope(undefined);

  // ---- TASK-318: the book has one warehouse, MAIN, called "คลังสินค้า".
  await oneWarehouse();

  console.log(
    `PASS: book scope hides ${outside.length} menu pages and ${BOOK_HIDDEN_APIS.length} APIs (promotions included); one warehouse (MAIN) on screens, reads and writes; dashboards of ${ROLES.length} roles link only inside the book; only Admin starts customer requests; unset scope unchanged (offline)`,
  );
} finally {
  setScope(original);
}
