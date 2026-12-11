// TASK-313: CEO (ประธานเจ้าหน้าที่บริหาร) — offline. Run:
// node --no-warnings --loader ./scripts/ts-test-loader.mjs scripts/test-ceo-role.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { canSeePage } from '../src/config/access.ts';
import { ADMIN_PAGES } from '../src/config/navigation.ts';
import {
  COST_ROLES,
  ORDER_ACTION_ROLES,
  QUOTE_ACTION_ROLES,
  QUOTE_APPROVER_ROLES,
  canHaveTerritory,
  isSeller,
} from '../src/config/roles.ts';
import { userCreateInput } from '../src/server/validation/users.ts';

// Default (full) scope; scripts/test-book-scope.mjs covers PROJECT_SCOPE=book.
delete process.env.PROJECT_SCOPE;

function load(file) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(path.resolve(file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, {
    exports,
    process,
    require(name) {
      if (name.startsWith('@/')) return load('src/' + name.slice(2) + '.ts');
      if (name.startsWith('./'))
        return load(path.join(path.dirname(path.resolve(file)), name + '.ts'));
      throw new Error('Unexpected runtime dependency: ' + name);
    },
  });
  return exports;
}

// 1. Pages: a read-and-approve role. No document creation, no admin, no finance.
const hidden = [
  '/quotes/create',
  '/orders/create',
  '/customers/create',
  '/customers/requests',
  '/customers/dashboard/create',
  '/billing/create',
  '/purchases',
  '/expenses',
  '/reports/finance',
  '/products/create',
  '/users',
  '/audit-logs',
  '/settings',
];
for (const href of hidden) assert.equal(canSeePage(href, 'CEO'), false, href);
for (const href of [
  '/',
  '/quotes',
  '/orders',
  '/customers',
  '/reports/sales/summary',
  '/reports/sales/sellers',
  '/reports/inventory/summary',
])
  assert.equal(canSeePage(href, 'CEO'), true, href);

// 2. Quotations: approve / reject / return like MANAGER. Nothing else.
assert.deepEqual(QUOTE_APPROVER_ROLES, ['MANAGER', 'CEO']);
for (const [action, roles] of Object.entries(QUOTE_ACTION_ROLES))
  assert.equal(roles.includes('CEO'), ['approve', 'reject', 'return'].includes(action), action);
for (const action of ['approve', 'reject', 'return'])
  assert.ok(QUOTE_ACTION_ROLES[action].includes('MANAGER'), action);

// 3. Orders: no CEO action. Approve stays MANAGER only; complete (stock cut) ADMIN only.
for (const [action, roles] of Object.entries(ORDER_ACTION_ROLES))
  assert.ok(!roles.includes('CEO'), 'order ' + action);
assert.deepEqual(ORDER_ACTION_ROLES.approve, ['MANAGER']);
assert.deepEqual(ORDER_ACTION_ROLES.complete, ['ADMIN']);

// 4. No cost or profit, no finance section, not a seller, no territory.
assert.ok(!COST_ROLES.includes('CEO'));
assert.ok(!isSeller('CEO') && !canHaveTerritory('CEO'));
const sections = load('src/server/dashboard/sections.ts').dashboardSections('CEO');
assert.equal(
  JSON.stringify(sections),
  JSON.stringify({ finance: false, purchases: false, inventory: false, customerRequests: false }),
);
assert.ok(
  userCreateInput({
    name: 'ซีอีโอ',
    email: 'ceo@example.com',
    password: '12345678',
    roleId: 'CEO',
  }),
);

// 5. Dashboard: the MANAGER view for the whole company (source guard; data tests need a DB).
const dashboard = fs.readFileSync('src/server/dashboard/service.ts', 'utf8');
assert.match(dashboard, /const company = actor\.roleId === 'CEO'/);
assert.match(dashboard, /if \(manager \|\| company\) \{/);
assert.match(
  fs.readFileSync('src/components/dashboard/role-dashboard.tsx', 'utf8'),
  /ภาพรวมบริษัท/,
);

const menu = ADMIN_PAGES.filter((p) => canSeePage(p.href, 'CEO')).map((p) => p.href);
assert.ok(!menu.some((href) => hidden.includes(href)));
console.log(
  `PASS: ceo role access, quotation approval only, no cost (${menu.length} pages visible)`,
);
