// TASK-313: PROJECT_SCOPE=book hides what the project book does not cover; unset = unchanged.
// Offline. Run: node --no-warnings --loader ./scripts/ts-test-loader.mjs scripts/test-book-scope.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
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

const visibleMatrix = () =>
  ROLES.flatMap((role) =>
    ADMIN_PAGES.map((page) => `${role} ${page.href} ${canSeePage(page.href, role)}`),
  );

try {
  // ---- Unset: nothing is hidden and nothing changes.
  setScope(undefined);
  const full = visibleMatrix();
  for (const href of [...BOOK_HIDDEN_PAGES, ...BOOK_HIDDEN_APIS, '/api/promotions'])
    for (const method of ['GET', 'POST', 'PATCH', 'DELETE'])
      assert.equal(hiddenByScope(href, method), false, `unset ${method} ${href}`);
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
    assert.ok(hiddenByScope(api) && hiddenByScope(api, 'POST'), api);
  // Promotions: the quotation/order forms read them; management writes are closed.
  for (const api of ['/api/promotions', '/api/promotions/1']) {
    assert.equal(hiddenByScope(api, 'GET'), false, 'GET ' + api);
    for (const method of ['POST', 'PATCH', 'PUT', 'DELETE'])
      assert.equal(hiddenByScope(api, method), true, method + ' ' + api);
  }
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
    assert.equal(hiddenByScope(api, 'GET'), false, api);
    assert.equal(hiddenByScope(api, 'POST'), false, api);
  }

  // ---- Book: the proxy enforces it (404 JSON for APIs, not-found rewrite for pages).
  for (const [url, method] of [
    ['/api/billing', 'GET'],
    ['/api/expenses', 'POST'],
    ['/api/promotions', 'POST'],
    ['/api/promotions/1', 'PATCH'],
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
  const promotions = await call('/api/promotions?status=ใช้งาน&limit=100');
  assert.notEqual(promotions.status, 404);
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

  setScope(undefined);
  assert.deepEqual(
    [
      ...load('src/app/users/user-ui.ts')
        .selectableRoles()
        .map(([id]) => id),
    ],
    ROLES,
  );
  console.log(
    `PASS: book scope hides ${outside.length} menu pages and ${BOOK_HIDDEN_APIS.length} APIs (+ promotion writes); unset scope unchanged (offline)`,
  );
} finally {
  setScope(original);
}
