// TASK-318: PROJECT_SCOPE=book hides receipts received into another warehouse.
// Offline: real services and real SQL on the project's migrations inside PGlite, an in-memory
// Postgres in this process (no network, no env file, no project database). PGlite comes with
// the prisma package.
// Run: node --no-warnings --loader ./scripts/ts-test-loader.mjs scripts/test-book-receipts.mjs
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { Prisma } from '../src/generated/prisma/client.ts';

const requireHost = createRequire(import.meta.url);
const { PGlite } = requireHost('@electric-sql/pglite');
const original = process.env.PROJECT_SCOPE;
const setScope = (value) => {
  if (value === undefined) delete process.env.PROJECT_SCOPE;
  else process.env.PROJECT_SCOPE = value;
};
const json = (value) => JSON.parse(JSON.stringify(value));

async function migratedDatabase() {
  const db = new PGlite();
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;');
  const dir = 'prisma/migrations';
  let pending = fs
    .readdirSync(dir)
    .filter((name) => fs.existsSync(path.join(dir, name, 'migration.sql')))
    .sort();
  // Folder names do not sort in dependency order: retry what failed until nothing changes.
  for (let before = Infinity; pending.length < before;) {
    before = pending.length;
    const failed = [];
    for (const name of pending)
      try {
        await db.exec(fs.readFileSync(path.join(dir, name, 'migration.sql'), 'utf8'));
      } catch {
        failed.push(name);
        await db.exec('ROLLBACK').catch(() => {});
      }
    pending = failed;
  }
  // The only one that may fail: it moves old demo rows, and there are none here.
  assert.deepEqual(pending, ['20261001101152_retire_demo_storage']);
  return db;
}

const db = await migratedDatabase();
const adapter = (client) => ({
  $queryRaw: async (q) => (await client.query(q.text, q.values)).rows,
  $executeRaw: async (q) => (await client.query(q.text, q.values)).affectedRows ?? 0,
  auditEvent: { create: async () => ({}) },
});
const prisma = { $transaction: (fn) => db.transaction((t) => fn(adapter(t))) };

const cache = new Map();
function load(file) {
  const full = ['', '.ts', '.tsx', '/index.ts']
    .map((ext) => path.resolve(file) + ext)
    .find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
  if (cache.has(full)) return cache.get(full).exports;
  const mod = { exports: {} };
  cache.set(full, mod);
  const code = ts.transpileModule(fs.readFileSync(full, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, {
    exports: mod.exports,
    module: mod,
    process,
    console,
    URL,
    URLSearchParams,
    crypto: globalThis.crypto,
    require(name) {
      if (name === 'server-only') return {};
      if (name === '@/generated/prisma/client') return { Prisma };
      if (name === '@/server/db/prisma')
        return { getPrismaClient: () => prisma, readWithConnectionRetry: (fn) => fn(prisma) };
      if (name.startsWith('@/')) return load('src/' + name.slice(2));
      if (name.startsWith('.')) return load(path.join(path.dirname(full), name));
      return requireHost(name);
    },
  });
  return mod.exports;
}
const ops = load('src/server/operations/service.ts');
const reports = load('src/server/reports/inventory.ts');

// ---- Master data.
const admin = { id: crypto.randomUUID(), name: 'T-ADMIN', roleId: 'ADMIN' };
const [product, category, order, orderLine] = Array.from({ length: 4 }, () => crypto.randomUUID());
const warehouses = {};
await db.query(
  'INSERT INTO users(id,employee_code,email,name,updated_at) VALUES($1,$2,$3,$4,now())',
  [admin.id, 'T318', 't318@example.invalid', admin.name],
);
for (const code of ['MAIN', 'MARKETING', 'DISPOSAL']) {
  warehouses[code] = crypto.randomUUID();
  await db.query('INSERT INTO warehouses(id,code,name) VALUES($1,$2,$3)', [
    warehouses[code],
    code,
    'N-' + code,
  ]);
}
await db.query('INSERT INTO product_categories(id,code,name) VALUES($1,$2,$3)', [
  category,
  'TST',
  'T-category',
]);
await db.query(
  "INSERT INTO products(id,code,sequence,name,category_id,unit,sale_price,status,updated_at) VALUES($1,'TST-TAB-0001',1,'T-product',$2,'กล่อง',10,'ACTIVE',now())",
  [product, category],
);
await db.query(
  "INSERT INTO purchase_orders(id,code,status,order_date) VALUES($1,'PO-T','รอรับสินค้า',current_date)",
  [order],
);
await db.query(
  "INSERT INTO purchase_order_lines(id,purchase_order_id,product_id,product_name,quantity,unit_cost) VALUES($1,$2,$3,'T-product',10,5)",
  [orderLine, order, product],
);

// ---- Stock, received through the real command wherever the system can do it.
const day = (offset) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(
    new Date(Date.now() + offset * 86400000),
  );
const prefix = 'GR-' + (Number(day(0).slice(0, 4)) + 543) + '-';
const write = (body) => ops.inventoryWrite(admin, { idempotencyKey: crypto.randomUUID(), ...body });
const lotFields = { totalCost: '50.00', manufacturedOn: day(-30), expiresOn: day(30) };
let sequence = 0;
async function receive(warehouse, extra = {}, quantity = 5) {
  const result = await write({
    action: 'receive',
    code: prefix + String(++sequence).padStart(5, '0'),
    lots: [{ productId: product, warehouseId: warehouses[warehouse], quantity, ...lotFields }],
    ...extra,
  });
  return { receipt: result.data.id, lot: result.data.lotIds[0], code: result.data.code };
}
async function sellOut(lot, warehouse) {
  await db.query(
    "INSERT INTO stock_movements(lot_id,warehouse_id,quantity,kind,source_id,actor_user_id) SELECT lot_id,warehouse_id,-quantity,'ขาย',$3,$4 FROM stock_balances WHERE lot_id=$1 AND warehouse_id=$2",
    [lot, warehouses[warehouse], crypto.randomUUID(), admin.id],
  );
  await db.query('UPDATE stock_balances SET quantity=0 WHERE lot_id=$1 AND warehouse_id=$2', [
    lot,
    warehouses[warehouse],
  ]);
}
// Lots the command cannot create: a second lot of one receipt, and a lot with no receive record.
async function insertLot(receipt, warehouse, { movement = true } = {}) {
  const lot = crypto.randomUUID();
  await db.query(
    'INSERT INTO product_lots(id,receipt_id,product_id,lot_number,received_quantity,total_cost,manufactured_on,expires_on) VALUES($1,$2,$3,$4,5,50,$5,$6)',
    [lot, receipt, product, 'T-' + lot.slice(0, 8), day(-30), day(30)],
  );
  await db.query('INSERT INTO stock_balances(lot_id,warehouse_id,quantity) VALUES($1,$2,5)', [
    lot,
    warehouses[warehouse],
  ]);
  if (movement)
    await db.query(
      "INSERT INTO stock_movements(lot_id,warehouse_id,quantity,kind,source_id,actor_user_id) VALUES($1,$2,5,'รับเข้า',$3,$4)",
      [lot, warehouses[warehouse], receipt, admin.id],
    );
  return lot;
}

setScope(undefined);
const soldOut = await receive('MAIN');
await sellOut(soldOut.lot, 'MAIN');
const marketing = await receive('MARKETING');
const disposal = await receive('DISPOSAL');
await sellOut(disposal.lot, 'DISPOSAL');
const moved = await receive('MARKETING');
await write({
  action: 'transfer',
  lotId: moved.lot,
  warehouseId: warehouses.MARKETING,
  targetWarehouseId: warehouses.MAIN,
  quantity: 5,
  reason: 'test',
});
const ordered = await receive('MAIN', { purchaseOrderLineId: orderLine }, 4);
const mixed = await receive('MAIN');
const mixedMarketing = await insertLot(mixed.receipt, 'MARKETING');
const unrecorded = { receipt: crypto.randomUUID() };
await db.query('INSERT INTO stock_receipts(id,code,actor_user_id) VALUES($1,$2,$3)', [
  unrecorded.receipt,
  'T-NO-RECORD',
  admin.id,
]);
unrecorded.lot = await insertLot(unrecorded.receipt, 'MAIN', { movement: false });

const read = async (query) => json(await ops.inventoryRead(admin, new URLSearchParams(query)));
const notFound = (promise, label) =>
  assert.rejects(promise, (e) => e.status === 404 && e.message === 'ไม่พบข้อมูล', label);
const sorted = (ids) => [...ids].sort();
// Every page of a list, checking each page reports the same total as what the pages hold.
async function allPages(query, limit) {
  const found = [];
  const total = (await read(query + '&limit=' + limit)).pagination.total;
  for (let offset = 0; offset < total; offset += limit) {
    const page = await read(`${query}&limit=${limit}&offset=${offset}`);
    assert.equal(page.pagination.total, total, query);
    assert.equal(page.data.length, Math.min(limit, total - offset), query);
    found.push(...page.data);
  }
  assert.deepEqual((await read(`${query}&limit=${limit}&offset=${total}`)).data, [], query);
  return found;
}
const report = async (view) =>
  json(await reports.inventoryReport(admin, view, new URLSearchParams('limit=100'))).data;

const shownLots = [soldOut.lot, ordered.lot, mixed.lot, unrecorded.lot];
const hiddenLots = [marketing.lot, disposal.lot, moved.lot, mixedMarketing];
const shownReceipts = [soldOut.receipt, ordered.receipt, mixed.receipt, unrecorded.receipt];
const hiddenReceipts = [marketing.receipt, disposal.receipt, moved.receipt];

try {
  // ---- Book: the lists show what was received into MAIN, whatever is left of it.
  setScope('book');
  for (const view of ['view=receipt-items', 'view=lots&productId=' + product]) {
    for (const limit of [1, 3, 100])
      assert.deepEqual(sorted((await allPages(view, limit)).map((r) => r.id)), sorted(shownLots));
  }
  const history = (await read('view=receipt-items')).data;
  const empty = history.find((r) => r.id === soldOut.lot);
  assert.deepEqual(
    [empty.quantity, empty.balances.length, empty.receiptCode],
    [0, 1, soldOut.code],
    'received into MAIN and sold out stays listed',
  );
  assert.deepEqual(
    (await read('view=receipt-items&lotId=' + soldOut.lot)).data.map((r) => r.id),
    [soldOut.lot],
    'its receipt page opens',
  );
  for (const lot of hiddenLots)
    await notFound(read('view=receipt-items&lotId=' + lot + '&limit=1&offset=0'), 'hidden lot');
  await notFound(read('view=receipt-items&lotId=' + crypto.randomUUID()), 'unknown lot');
  assert.equal((await read('view=receipt-items&search=' + marketing.code)).pagination.total, 0);

  // Receipts list: same rule per receipt, and only the MAIN part of a mixed one.
  for (const limit of [1, 3, 100])
    assert.deepEqual(
      sorted((await allPages('view=receipts', limit)).map((r) => r.id)),
      sorted(shownReceipts),
    );
  const [mixedReceipt] = (await read('view=receipts&receiptId=' + mixed.receipt)).data;
  assert.deepEqual(
    mixedReceipt.lots.map((l) => l.lotId),
    [mixed.lot],
  );
  for (const receipt of hiddenReceipts)
    await notFound(read('view=receipts&receiptId=' + receipt), 'hidden receipt');

  // Current stock keeps what was transferred into MAIN, without a receipt link.
  const current = await allPages('view=lots&remaining=true', 2);
  assert.deepEqual(
    sorted(current.map((r) => r.id)),
    sorted([moved.lot, ordered.lot, mixed.lot, unrecorded.lot]),
  );
  assert.deepEqual(
    current.filter((r) => r.receiptHidden).map((r) => r.id),
    [moved.lot],
  );
  for (const view of ['movements', 'expiry']) {
    const rows = await report(view);
    const unlinked = rows.filter((r) => r.lotId === null);
    assert.ok(unlinked.length && unlinked.every((r) => r.receiptCode === moved.code), view);
    assert.ok(
      rows.filter((r) => r.lotId).every((r) => !hiddenLots.includes(r.lotId)),
      view + ' links',
    );
  }

  // A hidden receipt cannot be edited.
  const correct = (lot, quantity) => ({
    action: 'correct',
    lotId: lot,
    warehouseId: warehouses.MAIN,
    quantity,
    reason: 'test',
    ...lotFields,
  });
  await notFound(write(correct(moved.lot, 6)), 'correct hidden');
  // Sold out but received into MAIN: still editable.
  await write(correct(soldOut.lot, 6));
  // Editing a receipt linked to a purchase order sends no order and keeps the link.
  const link = async (receipt) =>
    (
      await db.query('SELECT purchase_order_line_id AS l FROM stock_receipts WHERE id=$1', [
        receipt,
      ])
    ).rows[0].l;
  assert.equal(await link(ordered.receipt), orderLine);
  await write(correct(ordered.lot, 6));
  assert.equal(await link(ordered.receipt), orderLine, 'purchase order link is kept');
  assert.equal(
    (await db.query('SELECT received_quantity AS q FROM product_lots WHERE id=$1', [ordered.lot]))
      .rows[0].q,
    6,
  );
  // Receiving in the book needs no purchase order.
  const plain = await receive('MAIN');
  assert.equal(await link(plain.receipt), null);
  assert.equal((await read('view=receipt-items')).pagination.total, shownLots.length + 1);

  // ---- Full system: nothing is hidden.
  setScope(undefined);
  const every = [...shownLots, ...hiddenLots, plain.lot];
  for (const view of ['view=receipt-items', 'view=lots&productId=' + product])
    assert.deepEqual(sorted((await allPages(view, 3)).map((r) => r.id)), sorted(every));
  assert.deepEqual(
    sorted((await allPages('view=receipts', 3)).map((r) => r.id)),
    sorted([...shownReceipts, ...hiddenReceipts, plain.receipt]),
  );
  for (const lot of hiddenLots)
    assert.equal((await read('view=receipt-items&lotId=' + lot)).data.length, 1);
  assert.equal(
    (await read('view=receipts&receiptId=' + mixed.receipt)).data[0].lots.length,
    2,
    'full mixed receipt',
  );
  assert.ok((await read('view=lots&remaining=true')).data.every((r) => !r.receiptHidden));
  for (const view of ['movements', 'expiry'])
    assert.ok(
      (await report(view)).every((r) => r.lotId),
      'full links ' + view,
    );
  await write(correct(moved.lot, 6));

  console.log(
    `PASS: book shows ${shownLots.length} lots received into MAIN (sold out included), hides ${hiddenLots.length} received elsewhere (lists, totals, paging, 404, edit), keeps purchase order links; unset scope shows all (offline, in-memory Postgres)`,
  );
} finally {
  setScope(original);
  await db.close();
}
