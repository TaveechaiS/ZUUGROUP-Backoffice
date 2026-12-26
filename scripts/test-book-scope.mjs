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
function appLoader(extra = {}, dashboards = false) {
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
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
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
  return (file) => loadFile(path.resolve(file));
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
    '/quotes/create',
    '/orders',
    '/orders/create',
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
    if (role === 'ADMIN') {
      assert.deepEqual(requested, ['summary', 'sales', 'stock', 'customers', 'products', 'system']);
      assert.ok(!requested.includes('finance'));
    } else assert.deepEqual(requested, []);
  }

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
  assert.ok(fullBoards.ADMIN.html.includes('โปรโมชันใช้งาน'), 'full admin keeps promotion card');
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
    assert.ok(requests.some((r) => r.startsWith('GET /api/promotions')), 'full form loads promotions');
    assert.ok(renderTotals(0, true).includes('ส่วนลดท้ายบิล (โปรโมชัน)'), 'full totals unchanged');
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
        error.status === 409 &&
        error.message === 'เอกสารนี้ใช้โปรโมชัน แก้ไขได้ในโหมดปกติเท่านั้น',
    );
    assert.doesNotThrow(() => assertEditableInBookScope(null));
  }
  setScope(undefined);

  console.log(
    `PASS: book scope hides ${outside.length} menu pages and ${BOOK_HIDDEN_APIS.length} APIs (promotions included); dashboards of ${ROLES.length} roles link only inside the book; only Admin starts customer requests; unset scope unchanged (offline)`,
  );
} finally {
  setScope(original);
}
