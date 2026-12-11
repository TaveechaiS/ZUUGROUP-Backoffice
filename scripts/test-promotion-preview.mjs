// TASK-316: POST /api/promotion-preview must return exactly what a save would store (line prices,
// bill discount, amount, gifts) without writing anything. Every write in this test runs in one
// transaction that is rolled back.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import ts from 'typescript';
import dotenv from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Prisma } from '../src/generated/prisma/client.ts';
dotenv.config({ path: '.env.local', quiet: true });
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
const rollback = Error('ROLLBACK_TEST');
const counts = () =>
  db.$queryRaw`SELECT (SELECT count(*)::int FROM sales_orders) AS orders,(SELECT count(*)::int FROM quotations) AS quotes,(SELECT count(*)::int FROM promotions) AS promotions,(SELECT count(*)::int FROM users) AS users`;
const baseline = (await counts())[0];
let passed = 0;
// The preview's opening statement must be accepted by a real interactive transaction with an
// isolation level (the module test below shares one outer transaction instead). Reads only.
{
  const [row] = await db.$transaction(
    async (t) => {
      await t.$executeRaw(Prisma.sql`SET TRANSACTION READ ONLY`);
      return t.$queryRaw`SELECT current_setting('transaction_read_only') AS ro,current_setting('transaction_isolation') AS iso`;
    },
    { isolationLevel: 'RepeatableRead' },
  );
  assert.deepEqual(row, { ro: 'on', iso: 'repeatable read' });
  passed++;
  console.log('PASS: transaction จริงรับ SET TRANSACTION READ ONLY + RepeatableRead');
}
try {
  await db.$transaction(
    async (tx) => {
      const cache = new Map();
      let identity = null;
      function load(file) {
        file = path.resolve(file);
        if (cache.has(file)) return cache.get(file);
        const exports = {};
        cache.set(file, exports);
        const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
          compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
        }).outputText;
        vm.runInNewContext(code, {
          exports,
          Date,
          Error,
          Intl,
          JSON,
          URLSearchParams,
          Response,
          Headers,
          File,
          Blob,
          Buffer,
          console,
          process,
          require(name) {
            if (name === 'server-only') return {};
            if (name === 'node:crypto') return crypto;
            if (name === '@/generated/prisma/client') return { Prisma };
            if (name === '@/server/db/prisma')
              return {
                getPrismaClient: () =>
                  new Proxy(tx, {
                    get: (target, key) =>
                      key === '$transaction'
                        ? (fn) => fn(tx)
                        : typeof target[key] === 'function'
                          ? target[key].bind(target)
                          : target[key],
                  }),
              };
            if (name === '@/server/auth/current-user')
              return { getCurrentApiUser: async () => identity };
            if (name === '@/server/auth/api-authorization') return { hasSameOrigin: () => true };
            if (name.startsWith('@/')) {
              const base = 'src/' + name.slice(2);
              return load(fs.existsSync(base + '.ts') ? base + '.ts' : base + '.tsx');
            }
            if (name.startsWith('.')) return load(path.resolve(path.dirname(file), name + '.ts'));
            throw Error('Unexpected dependency ' + name);
          },
        });
        return exports;
      }
      const promo = load('src/server/promotions/service.ts');
      const { promotionPreview } = load('src/server/promotions/preview.ts');
      const { promotionPreviewHandler } = load('src/server/promotions/handler.ts');
      const quotes = load('src/server/quotes/service.ts');
      const ops = load('src/server/operations/service.ts');
      const { bangkokDay, addDays } = load('src/server/operations/domain.ts');
      const today = bangkokDay();
      const key = () => crypto.randomUUID();
      const prefix = 'T316-' + key().slice(0, 8);
      async function savepoint(fn) {
        await tx.$executeRawUnsafe('SAVEPOINT module_test');
        try {
          return await fn();
        } finally {
          await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT module_test');
          await tx.$executeRawUnsafe('RELEASE SAVEPOINT module_test');
        }
      }
      const rejects = (fn, status) =>
        savepoint(() =>
          assert.rejects(fn, (e) => e.status === status || assert.fail(`${e.status} ${e.message}`)),
        );
      async function test(name, fn) {
        await fn();
        passed++;
        console.log('PASS: ' + name);
      }

      // ---- Fixtures: users, territory, customers, products, stock, promotions.
      const user = async (role, tag = role) => {
        const id = key();
        await tx.user.create({
          data: {
            id,
            employeeCode: prefix + tag,
            email: `${prefix}${tag}@example.invalid`,
            name: `${tag} ทดสอบ ${prefix}`,
            userRole: { create: { roleId: role } },
          },
        });
        return { id, name: `${tag} ทดสอบ ${prefix}`, roleId: role };
      };
      const admin = await user('ADMIN');
      const seller = await user('SALES', 'S1');
      const otherSeller = await user('SALES', 'S2');
      const ceo = await user('CEO');
      const territory = async (tag, member) => {
        const [row] =
          await tx.$queryRaw`INSERT INTO sales_territories(code,name) VALUES(${prefix + tag},${prefix + tag}) RETURNING id`;
        await tx.$executeRaw`INSERT INTO sales_territory_sales(territory_id,user_id) VALUES(${row.id}::uuid,${member.id}::uuid)`;
        return row.id;
      };
      const east = await territory('E', seller);
      const west = await territory('W', otherSeller);
      const customer = async (tag, territoryId) => {
        const id = key();
        await tx.customer.create({
          data: { id, code: prefix + tag, name: `ลูกค้าทดสอบ ${prefix}${tag}` },
        });
        await tx.$executeRaw`UPDATE customers SET territory_id=${territoryId}::uuid WHERE id=${id}::uuid`;
        return id;
      };
      const customerId = await customer('C1', east);
      const westCustomer = await customer('C2', west);

      const template = await tx.product.findFirst({ where: { deletedAt: null } });
      assert.ok(template, 'ต้องมี master สินค้า');
      const free = (
        await tx.$queryRaw`SELECT s FROM generate_series(9999,1,-1) s WHERE NOT EXISTS (SELECT 1 FROM products p WHERE p.sequence=s OR p.code=${'ZD-ZD-'}||lpad(s::text,4,'0')) LIMIT 3`
      ).map((row) => row.s);
      const product = async (n, salePrice) => {
        const id = key();
        await tx.product.create({
          data: {
            id,
            code: `ZD-ZD-${String(free[n - 1]).padStart(4, '0')}`,
            sequence: free[n - 1],
            name: `${prefix} สินค้า ${n}`,
            categoryId: template.categoryId,
            dosageFormId: template.dosageFormId,
            drugId: template.drugId,
            defaultWarehouseId: template.defaultWarehouseId,
            unit: 'กล่อง',
            salePrice,
          },
        });
        return id;
      };
      const p1 = await product(1, '100'),
        p2 = await product(2, '100'),
        p3 = await product(3, '250.50');
      const main = (await tx.warehouse.findUnique({ where: { code: 'MAIN' } })).id;
      const marketing = (await tx.warehouse.findUnique({ where: { code: 'MARKETING' } })).id;
      await tx.$executeRaw`UPDATE inventory_policy SET sale_months=0 WHERE id=1`;
      const receive = async (productId, quantity, warehouseId = main) =>
        ops.inventoryWrite(admin, {
          action: 'receive',
          idempotencyKey: key(),
          code: (await ops.operationOptions(admin)).data.nextReceiptCode,
          lots: [
            {
              productId,
              warehouseId,
              quantity,
              totalCost: String(quantity * 10),
              manufacturedOn: '2026-01-01',
              expiresOn: addDays(today, 400),
            },
          ],
        });
      await receive(p1, 200);
      await receive(p2, 200);
      await receive(p3, 50);
      await receive(p2, 20, marketing);
      const promotion = async (extra) =>
        (
          await promo.promotionWrite(admin, {
            idempotencyKey: key(),
            name: 'โปร ' + prefix,
            startsOn: today,
            endsOn: addDays(today, 10),
            gifts: [],
            ...extra,
          })
        ).data.id;
      const percent = await promotion({
        minType: 'มูลค่า',
        minValue: '1000',
        rewardType: 'ส่วนลด%',
        discountValue: '5',
        productIds: [p1, p3],
      });
      const baht = await promotion({
        minType: 'มูลค่า',
        minValue: '300',
        rewardType: 'ส่วนลดบาท',
        discountValue: '150',
        productIds: [p1],
      });
      const gift = await promotion({
        minType: 'จำนวน',
        minValue: '3',
        rewardType: 'ของแถม',
        productIds: [p1],
        gifts: [{ productId: p2, quantity: 1, warehouseId: marketing }],
      });
      const byQuantity = await promotion({
        minType: 'จำนวน',
        minValue: '4',
        rewardType: 'ส่วนลด%',
        discountValue: '10',
        productIds: [p1],
      });
      const expired = await promotion({
        startsOn: addDays(today, -10),
        endsOn: addDays(today, -1),
        minType: 'จำนวน',
        minValue: '1',
        rewardType: 'ส่วนลด%',
        discountValue: '10',
        productIds: [p1],
      });

      // ---- Helpers: preview vs. what a save stores.
      // Results come from another vm realm: compare plain JSON so prototypes do not matter.
      const plain = (value) => JSON.parse(JSON.stringify(value));
      const preview = async (actor, body) => plain(await promotionPreview(actor, body));
      const readDoc = async (kind, id) =>
        plain(
          kind === 'quote'
            ? (await quotes.quoteRead(admin, new URLSearchParams(), id)).data
            : (await ops.orderRead(admin, new URLSearchParams(), id)).data,
        );
      const save = (kind, actor, body, id) =>
        kind === 'quote' ? quotes.quoteWrite(actor, body, id) : ops.orderWrite(actor, body, id);
      // The saved document lists lines in its own order; compare them by product.
      const byProduct = (rows) =>
        [...rows].sort((a, b) =>
          a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0,
        );
      const stored = (doc) => ({
        billDiscount: doc.billDiscount,
        amount: doc.amount,
        gifts: byProduct(
          doc.lines
            .filter((line) => line.isGift)
            .map((line) => ({ productId: line.productId, quantity: line.quantity })),
        ),
        lines: byProduct(
          doc.lines
            .filter((line) => !line.isGift)
            .map((line) => ({ productId: line.productId, unitPrice: line.unitPrice })),
        ),
      });
      const previewed = (data) => ({
        billDiscount: data.billDiscount,
        amount: data.amount,
        gifts: byProduct(data.gifts.map((g) => ({ productId: g.productId, quantity: g.quantity }))),
        lines: byProduct(data.lines),
      });
      // Reached: the preview equals the saved document. Not reached: the save is refused (409).
      async function matchesSave(kind, promotionId, lines, actor = admin) {
        const result = (
          await savepoint(() => preview(actor, { kind, customerId, promotionId, lines }))
        ).data;
        if (!result.reached) {
          assert.equal(result.billDiscount, '0.00');
          await rejects(
            () => save(kind, actor, { idempotencyKey: key(), customerId, promotionId, lines }),
            409,
          );
          return result;
        }
        const doc = await savepoint(async () =>
          readDoc(
            kind,
            (await save(kind, actor, { idempotencyKey: key(), customerId, promotionId, lines }))
              .data.id,
          ),
        );
        assert.deepEqual(previewed(result), stored(doc));
        return result;
      }

      for (const kind of ['quote', 'order']) {
        await test(`${kind}: % ครบพอดี 1000.00 → ส่วนลด 5% ตรงกับหลังบันทึก`, async () => {
          const r = await matchesSave(kind, percent, [{ productId: p1, quantity: 10 }]);
          assert.equal(r.reached, true);
          assert.equal(r.billDiscount, '50.00');
          assert.equal(r.amount, '950.00');
          assert.equal(r.subtotal, '1000.00');
        });
        await test(`${kind}: ขาด 0.01 บาท → ไม่ถึงเงื่อนไข shortBy 0.01, บันทึกได้ 409`, async () => {
          const r = await matchesSave(kind, percent, [
            { productId: p1, quantity: 10, discount: '0.01' },
          ]);
          assert.equal(r.reached, false);
          assert.equal(r.shortBy, '0.01');
          assert.equal(r.amount, '999.99');
        });
        await test(`${kind}: สินค้าที่ไม่ร่วมรายการไม่นับเข้าเงื่อนไข`, async () => {
          const r = await matchesSave(kind, percent, [
            { productId: p1, quantity: 9 },
            { productId: p2, quantity: 5 },
          ]);
          assert.equal(r.reached, false);
          assert.equal(r.eligibleValue, '900.00');
          assert.equal(r.shortBy, '100.00');
          assert.equal(r.subtotal, '1400.00');
        });
        await test(`${kind}: ส่วนลดบรรทัด + ราคาทศนิยม + ปัดเศษ % ตรงกับหลังบันทึก`, async () => {
          const r = await matchesSave(kind, percent, [
            { productId: p1, quantity: 8, discount: '10' },
            { productId: p3, quantity: 1 },
            { productId: p2, quantity: 1, discount: '5.5' },
          ]);
          assert.equal(r.reached, true);
          assert.equal(r.eligibleValue, '1040.50');
          assert.equal(r.billDiscount, '52.03');
        });
        await test(`${kind}: ส่วนลดบาท ไม่ถึง/ถึง ตรงกับหลังบันทึก`, async () => {
          assert.equal(
            (await matchesSave(kind, baht, [{ productId: p1, quantity: 2 }])).shortBy,
            '100.00',
          );
          const r = await matchesSave(kind, baht, [{ productId: p1, quantity: 3 }]);
          assert.equal(r.billDiscount, '150.00');
          assert.equal(r.amount, '150.00');
        });
        await test(`${kind}: ของแถม ไม่ถึง (ขาด 1 ชิ้น)/ถึง ตรงกับหลังบันทึก`, async () => {
          const short = await matchesSave(kind, gift, [{ productId: p1, quantity: 2 }]);
          assert.equal(short.shortBy, '1');
          assert.deepEqual(short.gifts, []);
          const r = await matchesSave(kind, gift, [{ productId: p1, quantity: 3 }]);
          assert.deepEqual(
            r.gifts.map((g) => [g.productId, g.quantity]),
            [[p2, 1]],
          );
          assert.equal(r.billDiscount, '0.00');
          assert.equal(r.amount, '300.00');
        });
        await test(`${kind}: เงื่อนไขจำนวนชิ้น ส่วนลด% ตรงกับหลังบันทึก`, async () => {
          assert.equal(
            (await matchesSave(kind, byQuantity, [{ productId: p1, quantity: 3 }])).shortBy,
            '1',
          );
          const r = await matchesSave(kind, byQuantity, [
            { productId: p1, quantity: 4, discount: '0.5' },
          ]);
          assert.equal(r.billDiscount, '39.95');
        });
        await test(`${kind}: Sales สร้างให้ลูกค้าในเขตตัวเอง ตรงกับหลังบันทึก`, async () => {
          assert.equal(
            (await matchesSave(kind, percent, [{ productId: p1, quantity: 11 }], seller))
              .billDiscount,
            '55.00',
          );
        });
      }

      await test('แก้เอกสาร: ใช้ราคาที่ล็อกไว้ ไม่ใช้ราคาขายใหม่ และตรงกับหลังบันทึก', async () => {
        for (const kind of ['quote', 'order']) {
          await savepoint(async () => {
            const docId = (
              await save(kind, seller, {
                idempotencyKey: key(),
                customerId,
                lines: [{ productId: p1, quantity: 10 }],
              })
            ).data.id;
            await tx.$executeRaw`UPDATE products SET sale_price=120 WHERE id=${p1}::uuid`;
            const lines = [
              { productId: p1, quantity: 10 },
              { productId: p3, quantity: 1 },
            ];
            const edit = (
              await savepoint(() =>
                preview(seller, { kind, documentId: docId, promotionId: percent, lines }),
              )
            ).data;
            const create = (
              await savepoint(() =>
                preview(seller, { kind, customerId, promotionId: percent, lines }),
              )
            ).data;
            assert.deepEqual(edit.lines, [
              { productId: p1, unitPrice: '100.00' },
              { productId: p3, unitPrice: '250.50' },
            ]);
            assert.equal(create.lines[0].unitPrice, '120.00');
            assert.equal(edit.billDiscount, '62.53');
            const doc = await readDoc(kind, docId);
            await save(
              kind,
              seller,
              {
                idempotencyKey: key(),
                action: 'edit',
                expectedUpdatedAt: new Date(doc.updatedAt).toISOString(),
                lines,
                promotionId: percent,
              },
              docId,
            );
            assert.deepEqual(previewed(edit), stored(await readDoc(kind, docId)));
            // Another seller cannot preview someone else's document.
            await rejects(
              () => preview(otherSeller, { kind, documentId: docId, promotionId: percent, lines }),
              403,
            );
          });
        }
      });

      await test('preview ไม่เขียนข้อมูล ไม่จองสต็อก และรันใน transaction แบบ read only', async () => {
        const snapshot = () =>
          tx.$queryRaw`SELECT (SELECT count(*)::int FROM quotations) AS quotes,(SELECT count(*)::int FROM quotation_lines) AS "quoteLines",(SELECT count(*)::int FROM sales_orders) AS orders,(SELECT count(*)::int FROM sales_order_lines) AS "orderLines",(SELECT count(*)::int FROM stock_reservations) AS reservations,(SELECT coalesce(sum(reserved),0)::int FROM stock_balances) AS reserved,(SELECT count(*)::int FROM operation_commands) AS commands,(SELECT count(*)::int FROM audit_events) AS audits`;
        await savepoint(async () => {
          const before = (await snapshot())[0];
          for (const kind of ['quote', 'order'])
            await preview(admin, {
              kind,
              customerId,
              promotionId: gift,
              lines: [{ productId: p1, quantity: 5 }],
            });
          assert.deepEqual((await snapshot())[0], before);
          await assert.rejects(
            () => tx.$executeRaw`UPDATE products SET name=name WHERE id=${p1}::uuid`,
            /read-only/,
          );
        });
      });

      await test('สิทธิ์และข้อผิดพลาด: 401, CEO 403, ลูกค้านอกเขต 403, โปรหมดช่วง 409, ไม่พบ 400/404', async () => {
        const body = (extra = {}) => ({
          kind: 'quote',
          customerId,
          promotionId: percent,
          lines: [{ productId: p1, quantity: 1 }],
          ...extra,
        });
        const call = async (actor, payload) => {
          identity = actor
            ? { id: actor.id, name: actor.name, userRole: { roleId: actor.roleId } }
            : null;
          return savepoint(() =>
            promotionPreviewHandler({ method: 'POST', json: async () => payload }),
          );
        };
        assert.equal((await call(null, body())).status, 401);
        const ok = await call(seller, body());
        assert.equal(ok.status, 200);
        assert.equal(ok.headers.get('Cache-Control'), 'private, no-store');
        assert.equal((await ok.json()).data.reached, false);
        const ceoAnswer = await call(ceo, body());
        assert.equal(ceoAnswer.status, 403);
        assert.equal((await ceoAnswer.json()).error.message, 'ไม่มีสิทธิ์ทำรายการนี้');
        assert.equal((await call(ceo, body({ kind: 'order' }))).status, 403);
        const outside = await call(seller, body({ customerId: westCustomer }));
        assert.equal(outside.status, 403);
        assert.equal((await outside.json()).error.message, 'ลูกค้ารายนี้ไม่อยู่ในเขตของคุณ');
        assert.equal((await call(otherSeller, body({ customerId: westCustomer }))).status, 200);
        assert.equal((await call(admin, body({ promotionId: expired }))).status, 409);
        assert.equal((await call(admin, body({ promotionId: key() }))).status, 400);
        assert.equal((await call(admin, body({ documentId: key() }))).status, 404);
        assert.equal((await call(admin, body({ kind: 'invoice' }))).status, 400);
        assert.equal((await call(admin, body({ lines: [] }))).status, 400);
        const overDiscount = await call(
          admin,
          body({ lines: [{ productId: p1, quantity: 1, discount: '100.01' }] }),
        );
        assert.equal(overDiscount.status, 400);
        assert.match((await overDiscount.json()).error.message, /เกินราคารวมของรายการ/);
      });
      throw rollback;
    },
    { timeout: 180000, maxWait: 10000 },
  );
} catch (error) {
  if (error !== rollback) {
    console.error('Test failed:', error.stack ?? error.message);
    process.exitCode = 1;
  } else console.log(`Completed ${passed} checks; database changes rolled back.`);
} finally {
  const after = (await counts())[0];
  assert.deepEqual(after, baseline);
  console.log('Row counts unchanged:', JSON.stringify(after));
  await db.$disconnect();
}
