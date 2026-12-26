// TASK-326: stock or reservations block product deletion. DB is a stub; offline.
// Run: node scripts/test-product-delete-guard.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';

const host = createRequire(import.meta.url);
const sql = (strings, ...values) => ({ text: strings.join('?'), values });
let balances = [];
let calls = [];
const row = {
  id: '11111111-1111-4111-8111-111111111111',
  unit: 'กล่อง',
  deletedAt: null,
};
const tx = {
  $queryRaw: async (query) => {
    if (query.text.includes('pg_advisory_xact_lock')) {
      calls.push('lock');
      return [];
    }
    calls.push('stock');
    assert.ok(query.text.includes('FROM product_lots') && query.values.includes(row.id));
    const sum = (rows, pick) => rows.reduce((total, item) => total + pick(item), 0);
    return [
      {
        quantity: sum(balances, (b) => b.quantity),
        reserved: sum(balances, (b) => b.reserved),
        other: sum(
          balances.filter((b) => b.warehouse !== query.values[0]),
          (b) => b.quantity + b.reserved,
        ),
      },
    ];
  },
  product: {
    findUnique: async () => row,
    update: async () => {
      calls.push('update');
      throw new Error('DELETED');
    },
  },
};
const stubs = {
  'server-only': {},
  '@/generated/prisma/client': { Prisma: { sql } },
  '@/server/db/prisma': { getPrismaClient: () => ({ $transaction: (work) => work(tx) }) },
};
function load(file) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      exports,
      process,
      require(name) {
        if (name in stubs) return stubs[name];
        if (name.startsWith('@/config/') || name.startsWith('@/server/validation/'))
          return load('src/' + name.slice(2) + '.ts');
        if (name.startsWith('./') || name.startsWith('../')) {
          const target = path.join(path.dirname(file), name + '.ts');
          return fs.existsSync(target) ? load(target) : {};
        }
        if (name.startsWith('node:')) return host(name);
        return {};
      },
    },
  );
  return exports;
}
const { updateProduct } = load('src/server/products/service.ts');
const remove = () =>
  updateProduct(row.id, { action: 'delete', reason: 'ทดสอบ' }, 'actor').then(
    () => assert.fail('the stub never completes a delete'),
    (error) => error,
  );
const main = (quantity, reserved = 0) => ({ warehouse: 'MAIN', quantity, reserved });
const other = (quantity, reserved = 0) => ({ warehouse: 'MARKETING', quantity, reserved });
const GENERIC = 'ลบไม่ได้ สินค้านี้ยังมียอดคงเหลือในระบบ';

for (const scope of [undefined, 'book']) {
  if (scope) process.env.PROJECT_SCOPE = scope;
  else delete process.env.PROJECT_SCOPE;
  const blocked = async (rows, message) => {
    balances = rows;
    calls = [];
    const error = await remove();
    assert.equal(error.status, 409, error.message);
    assert.equal(error.message, message);
    assert.deepEqual(calls, ['lock', 'stock'], 'nothing is written');
  };
  await blocked([main(20), main(10)], 'ลบไม่ได้ สินค้านี้ยังมีคงเหลือ 30 กล่อง');
  await blocked([main(30, 5)], 'ลบไม่ได้ สินค้านี้ยังมีคงเหลือ 30 กล่อง และถูกจอง 5 กล่อง');
  await blocked([main(0, 5)], 'ลบไม่ได้ สินค้านี้ยังถูกจอง 5 กล่อง');
  await blocked([other(7)], scope ? GENERIC : 'ลบไม่ได้ สินค้านี้ยังมีคงเหลือ 7 กล่อง');
  await blocked([main(3), other(7)], scope ? GENERIC : 'ลบไม่ได้ สินค้านี้ยังมีคงเหลือ 10 กล่อง');
  // Nothing left anywhere: the delete goes ahead, in the same transaction after the check.
  for (const rows of [[], [main(0), other(0)]]) {
    balances = rows;
    calls = [];
    assert.equal((await remove()).message, 'DELETED');
    assert.deepEqual(calls, ['lock', 'stock', 'update']);
  }
}
// The lock key must stay the one receiving and reserving use.
const lock = 'pg_advisory_xact_lock(hashtextextended(';
for (const file of ['src/server/products/service.ts', 'src/server/operations/service.ts'])
  assert.ok(fs.readFileSync(file, 'utf8').includes(lock), file);
assert.match(
  fs.readFileSync('src/server/operations/service.ts', 'utf8'),
  /hashtextextended\(\$\{value\},0\)/,
);

console.log('PASS: stock, reservations and other warehouses block product deletion (offline)');
