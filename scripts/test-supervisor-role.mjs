// TASK-313: SUPERVISOR (หัวหน้าทีม) — offline. Run:
// node --no-warnings --loader ./scripts/ts-test-loader.mjs scripts/test-supervisor-role.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { Prisma } from '../src/generated/prisma/client.ts';
import { canSeePage } from '../src/config/access.ts';
import { ADMIN_PAGES } from '../src/config/navigation.ts';
import {
  canHaveTerritory,
  COST_ROLES,
  isSeller,
  ORDER_ACTION_ROLES,
  QUOTE_ACTION_ROLES,
} from '../src/config/roles.ts';
import { userCreateInput } from '../src/server/validation/users.ts';

// Default (full) scope; scripts/test-book-scope.mjs covers PROJECT_SCOPE=book.
delete process.env.PROJECT_SCOPE;

// Loads a server module with its @/ imports, without a database.
function loader(stubs) {
  const cache = new Map();
  return function load(file) {
    file = path.resolve(file);
    if (cache.has(file)) return cache.get(file);
    const exports = {};
    cache.set(file, exports);
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    vm.runInNewContext(code, {
      exports,
      process,
      URLSearchParams,
      Error,
      require(name) {
        if (name in stubs) return stubs[name];
        if (name.startsWith('@/')) return load('src/' + name.slice(2) + '.ts');
        if (name.startsWith('./')) return load(path.resolve(path.dirname(file), name + '.ts'));
        throw new Error('Unexpected runtime dependency: ' + name);
      },
    });
    return exports;
  };
}

// 1. Pages and menus: exactly what SALES sees.
for (const page of ADMIN_PAGES)
  assert.equal(canSeePage(page.href, 'SUPERVISOR'), canSeePage(page.href, 'SALES'), page.href);
for (const href of [
  '/quotes/create',
  '/orders/create',
  '/customers/create',
  '/customers/requests',
  '/customers/dashboard/create',
  '/reports/sales/sellers',
])
  assert.equal(canSeePage(href, 'SUPERVISOR'), true, href);
for (const href of ['/purchases', '/expenses', '/reports/finance', '/users', '/settings'])
  assert.equal(canSeePage(href, 'SUPERVISOR'), false, href);

// 2. Document rights: SALES rights, no approval and no stock completion.
for (const action of ['create', 'edit', 'cancel', 'convert'])
  assert.ok(QUOTE_ACTION_ROLES[action].includes('SUPERVISOR'), 'quote ' + action);
for (const action of ['approve', 'reject', 'return'])
  assert.ok(!QUOTE_ACTION_ROLES[action].includes('SUPERVISOR'), 'quote ' + action);
for (const action of ['create', 'edit', 'cancel'])
  assert.ok(ORDER_ACTION_ROLES[action].includes('SUPERVISOR'), 'order ' + action);
for (const action of ['approve', 'return', 'complete'])
  assert.ok(!ORDER_ACTION_ROLES[action].includes('SUPERVISOR'), 'order ' + action);
for (const [map, name] of [
  [QUOTE_ACTION_ROLES, 'quote'],
  [ORDER_ACTION_ROLES, 'order'],
])
  for (const [action, roles] of Object.entries(map))
    assert.equal(roles.includes('SUPERVISOR'), roles.includes('SALES'), `${name} ${action}`);
assert.ok(isSeller('SUPERVISOR') && isSeller('SALES') && !isSeller('MANAGER') && !isSeller('CEO'));
assert.ok(!COST_ROLES.includes('SUPERVISOR'));

// 3. Users: a supervisor may hold a territory (team = sales territory).
assert.ok(canHaveTerritory('SUPERVISOR'));
const user = (roleId) => ({
  name: 'ทดสอบ',
  email: 'test@example.com',
  password: '12345678',
  roleId,
  territoryId: '11111111-1111-4111-8111-111111111111',
});
assert.ok(userCreateInput(user('SUPERVISOR')));
assert.equal(userCreateInput(user('CEO')), null);

// 4. Data scope: the supervisor's own territory, like SALES; managers/CEO unscoped.
const load = loader({ 'server-only': {}, '@/generated/prisma/client': { Prisma } });
const scope = load('src/server/access/scope.ts');
const supervisor = { id: '22222222-2222-4222-8222-222222222222', roleId: 'SUPERVISOR' };
const scoped = scope.customerScope(supervisor, Prisma.sql`q.customer_id`);
assert.match(scoped.sql, /sales_territory_sales/);
assert.ok(scoped.values.includes(supervisor.id));
for (const roleId of ['MANAGER', 'CEO', 'ADMIN'])
  assert.equal(scope.customerScope({ id: supervisor.id, roleId }, Prisma.sql`x`).sql, '');
const tx = (rows) => ({ $queryRaw: async () => rows });
await assert.rejects(
  scope.assertCustomerInScope(
    tx([{ ok: false }]),
    supervisor,
    '33333333-3333-4333-8333-333333333333',
  ),
  (error) => error.status === 403,
);
await scope.assertCustomerInScope(
  tx([{ ok: true }]),
  supervisor,
  '33333333-3333-4333-8333-333333333333',
);
await scope.assertCustomerInScope(null, { id: supervisor.id, roleId: 'CEO' }, 'x');

// 5. Filters: a supervisor picks only its own territory and team members.
const seen = [];
const options = await scope.salesFilterOptions(
  { $queryRaw: async (sql) => (seen.push(sql), []) },
  supervisor,
);
// Objects built inside the VM have other prototypes: compare as JSON.
assert.equal(
  JSON.stringify(options),
  JSON.stringify({ filters: { territories: [], sellers: [] } }),
);
assert.equal(seen.length, 2);
for (const sql of seen) {
  assert.match(sql.sql, /sales_territory_sales/);
  assert.ok(sql.values.includes(supervisor.id));
}
assert.equal(
  JSON.stringify(await scope.salesFilterOptions(null, { id: supervisor.id, roleId: 'SALES' })),
  '{}',
);

const menu = ADMIN_PAGES.filter((p) => canSeePage(p.href, 'SUPERVISOR')).map((p) => p.href);
console.log(`PASS: supervisor role access, rights and team scope (${menu.length} pages visible)`);
