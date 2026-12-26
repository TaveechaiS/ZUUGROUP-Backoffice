// TASK-325: change own password. Auth and DB are stubs; no HTTP, credentials or database.
// Run: node scripts/test-change-password.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

const logs = [];
const capture = (...args) => logs.push(args.map(String).join(' '));
function loader(stubs) {
  const load = (file) => {
    const exports = {};
    const code = ts.transpileModule(fs.readFileSync(path.resolve(file), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    vm.runInNewContext(code, {
      exports,
      Date,
      process,
      console: { log: capture, warn: capture, error: capture },
      require(name) {
        if (name in stubs) return stubs[name];
        if (name.startsWith('@/')) return load('src/' + name.slice(2) + '.ts');
        if (name.startsWith('./')) return load(path.join(path.dirname(file), name + '.ts'));
        throw new Error('Unexpected runtime dependency: ' + name);
      },
    });
    return exports;
  };
  return load;
}

const OLD = 'old-secret-1';
const NEW = 'new-secret-2';
const WRONG = 'wrong-secret-3';
const actor = { id: '11111111-1111-4111-8111-111111111111', roleId: 'SALES' };
let events = [];
let calls = [];
let clock = 0;
let signInError = null;
let updateError = null;
const matches = (row, where) =>
  row.targetUserId === where.targetUserId &&
  row.action === where.action &&
  row.occurredAt > where.occurredAt.gt;
const auditEvent = {
  findFirst: async ({ where }) => events.filter((row) => matches(row, where)).at(-1) ?? null,
  count: async ({ where }) => events.filter((row) => matches(row, where)).length,
  create: async ({ data }) => {
    events.push({ ...data, occurredAt: new Date(Date.now() - 1000 + ++clock) });
  },
};
const db = { auditEvent, $queryRaw: async () => [] };
db.$transaction = async (work) => work(db);
const serviceStubs = {
  'server-only': {},
  'node:crypto': { randomUUID: () => 'request-' + ++clock },
  '@/lib/env': { getRequiredEnv: () => 'stub' },
  '@/server/db/prisma': { getPrismaClient: () => db },
  '@supabase/supabase-js': {
    createClient: (_url, _key, options) => {
      assert.equal(options.auth.persistSession, false);
      return {
        auth: {
          signInWithPassword: async ({ email, password }) => {
            calls.push(['signIn', email]);
            if (signInError) return { error: signInError };
            return { error: password === OLD ? null : { status: 400 } };
          },
          signOut: async ({ scope }) => calls.push(['signOut', scope]),
        },
      };
    },
  },
  '@/lib/supabase/server': {
    createSupabaseServerClient: async () => ({
      auth: {
        getUser: async () => ({ data: { user: { email: 'me@offline.invalid' } }, error: null }),
        updateUser: async (attributes) => {
          calls.push(['update', attributes.password]);
          return { error: updateError };
        },
      },
    }),
  },
};
const service = loader(serviceStubs)('src/server/auth/change-password.ts');
const change = (currentPassword, newPassword = NEW) =>
  service.changeOwnPassword(actor, {
    currentPassword,
    newPassword,
    confirmPassword: newPassword,
  });
const reset = () => {
  events = [];
  calls = [];
  signInError = updateError = null;
};
const actions = () => events.map((row) => row.action);
const count = (name) => calls.filter(([kind]) => kind === name).length;

// Success: the old password is checked first, then the signed-in session is updated.
let result = await change(OLD);
assert.equal(result.ok, true);
assert.deepEqual(calls, [
  ['signIn', 'me@offline.invalid'],
  ['update', NEW],
  ['signOut', 'local'],
]);
assert.deepEqual(actions(), ['PASSWORD_CHANGE_REQUESTED', 'PASSWORD_CHANGED']);
assert.ok(events.every((row) => row.targetUserId === actor.id && row.actorUserId === actor.id));

// A wrong old password changes nothing and says how many tries remain; then the account locks.
reset();
for (let left = 4; left >= 0; left--) {
  result = await change(WRONG);
  assert.equal(result.status, 400);
  assert.match(result.error, /รหัสผ่านเดิมไม่ถูกต้อง/);
  if (left) assert.ok(result.error.includes(`อีก ${left} ครั้ง`), result.error);
}
result = await change(OLD);
assert.equal(result.status, 429, 'the correct password is refused while locked');
assert.equal(count('signIn'), 5);
assert.equal(count('update'), 0);
// The window passes.
events.forEach((row) => (row.occurredAt = new Date(Date.now() - 16 * 60_000)));
assert.equal((await change(OLD)).ok, true);

// Success starts the count again.
reset();
for (let i = 0; i < 4; i++) await change(WRONG);
assert.equal((await change(OLD)).ok, true);
assert.ok((await change(WRONG)).error.includes('อีก 4 ครั้ง'));

// Outages and rejected new passwords do not use up attempts.
reset();
signInError = { status: 503 };
for (let i = 0; i < 7; i++) assert.equal((await change(OLD)).status, 503);
signInError = { status: 429 };
assert.equal((await change(OLD)).status, 429);
signInError = null;
updateError = { status: 422, code: 'weak_password' };
for (let i = 0; i < 7; i++) assert.equal((await change(OLD)).status, 400);
updateError = { status: 500, code: 'unexpected_failure', message: 'secret ' + NEW };
result = await change(OLD);
assert.equal(result.status, 503);
assert.match(result.error, /ยืนยันผล/);
assert.ok((await change(WRONG)).error.includes('อีก 4 ครั้ง'));
assert.ok(!actions().includes('PASSWORD_CHANGED'));

// Nothing recorded or logged contains a password.
const written = JSON.stringify(events) + logs.join('\n');
for (const secret of [OLD, NEW, WRONG]) assert.ok(!written.includes(secret), 'password leaked');
assert.ok(logs.length > 0);

// Route: same origin, browser session only, and no user id from the caller.
let signedIn = { id: actor.id, userRole: { roleId: 'SALES' } };
let sameOrigin = true;
const received = [];
const route = loader({
  'next/server': {
    NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) },
  },
  '@/server/auth/api-authorization': { hasSameOrigin: () => sameOrigin },
  '@/server/auth/current-user': { getCurrentApiUser: async () => signedIn },
  '@/server/auth/change-password': {
    changeOwnPassword: async (who, input) => {
      received.push([who, input]);
      return { ok: true };
    },
  },
})('src/app/api/auth/password/route.ts');
const valid = { currentPassword: OLD, newPassword: NEW, confirmPassword: NEW };
const post = (body, authorization = null) =>
  route.POST({ headers: { get: () => authorization }, json: async () => body });
assert.equal((await post(valid)).status, 200);
assert.equal(received[0][0].id, actor.id);
assert.equal((await post({ ...valid, userId: 'someone-else' })).status, 400);
assert.equal((await post({ ...valid, id: 'someone-else' })).status, 400);
assert.equal((await post(null)).status, 400);
assert.equal((await post({ ...valid, currentPassword: '' })).status, 400);
let response = await post({ ...valid, newPassword: 'short', confirmPassword: 'short' });
assert.match(response.body.error, /อย่างน้อย 8/);
response = await post({ ...valid, newPassword: OLD, confirmPassword: OLD });
assert.match(response.body.error, /ไม่ซ้ำ/);
response = await post({ ...valid, confirmPassword: NEW + 'x' });
assert.match(response.body.error, /ไม่ตรง/);
assert.equal((await post(valid, 'Bearer token')).status, 401);
signedIn = null;
assert.equal((await post(valid)).status, 401);
signedIn = { id: actor.id, userRole: { roleId: 'ADMIN' } };
sameOrigin = false;
assert.equal((await post(valid)).status, 403);
assert.equal(received.length, 1);

// Screen wiring (AGENTS 18): menu link, shell allowlist, every role, both modes.
const read = (file) => fs.readFileSync(file, 'utf8');
const shell = read('src/components/layout/admin-shell.tsx');
assert.ok(shell.includes("currentPath === '/account/password' ||"), 'route not in admin-shell');
assert.ok(shell.includes('<AccountMenu'));
assert.ok(read('src/components/layout/account-menu.tsx').includes('href="/account/password"'));
assert.ok(read('src/app/account/password/layout.tsx').includes('requireActiveUser'));
const { canSeePage } = loader({})('src/config/access.ts');
for (const role of ['ADMIN', 'SALES', 'SUPERVISOR', 'MANAGER', 'CEO', 'ACCOUNTING_CFO'])
  assert.ok(canSeePage('/account/password', role), role);
for (const file of [
  'src/app/account/password/page.tsx',
  'src/app/api/auth/password/route.ts',
  'src/server/auth/change-password.ts',
])
  assert.ok(!/console\./.test(read(file)), file + ': direct console use');

console.log(
  'PASS: change own password — old password checked, 5 tries in 15 minutes, session account only, no password in audit or logs (offline)',
);
