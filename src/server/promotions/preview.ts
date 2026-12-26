import 'server-only';
// TASK-316: what saving the quote/order form would apply for a promotion, computed in a
// read-only transaction with the same price and promotion rules as the save path. Nothing is
// locked, reserved or written; the save still re-checks everything (and still answers 409 when
// the condition is not reached).
import { Prisma } from '@/generated/prisma/client';
import { assertCustomerInScope } from '@/server/access/scope';
import { getPrismaClient } from '@/server/db/prisma';
import { RecordError } from '@/server/validation/records';
import { id, object, requestedLines } from '@/server/operations/domain';
import { allow, type Actor, type Tx } from '@/server/operations/service';
import { linePrice, saleProduct } from '@/server/operations/pricing';
import { computePromotion, loadPromotion, promotionGifts, type PaidLine } from './apply';
import { isSeller, ORDER_ACTION_ROLES, QUOTE_ACTION_ROLES } from '@/config/roles';
import type { PromotionPreview } from '@/types/api/promotions';
import { TRANSACTION_LIMITS } from '@/server/db/transaction';

type Kind = 'quote' | 'order';
const documents = {
  quote: {
    roles: QUOTE_ACTION_ROLES,
    missing: 'ไม่พบใบเสนอราคา',
    notOwner: 'Sales ดำเนินการได้เฉพาะใบที่สร้างเอง',
    header: (docId: string) =>
      Prisma.sql`SELECT customer_id AS "customerId",created_by_id AS "createdById" FROM quotations WHERE id=${docId}::uuid AND deleted_at IS NULL`,
    lines: (docId: string) =>
      Prisma.sql`SELECT product_id AS "productId",unit_price::text AS "unitPrice" FROM quotation_lines WHERE quotation_id=${docId}::uuid AND NOT is_gift`,
  },
  order: {
    roles: ORDER_ACTION_ROLES,
    missing: 'ไม่พบ Order',
    notOwner: 'Sales แก้ได้เฉพาะเอกสารที่สร้างเอง',
    header: (docId: string) =>
      Prisma.sql`SELECT customer_id AS "customerId",created_by_id AS "createdById" FROM sales_orders WHERE id=${docId}::uuid AND deleted_at IS NULL`,
    lines: (docId: string) =>
      Prisma.sql`SELECT product_id AS "productId",unit_price::text AS "unitPrice" FROM sales_order_lines WHERE order_id=${docId}::uuid AND NOT is_gift`,
  },
} as const;

function kindOf(value: unknown): Kind {
  if (value === 'quote' || value === 'order') return value;
  throw new RecordError(400, 'ประเภทเอกสารไม่ถูกต้อง');
}

// Products already on the document keep their saved price, as on save. Quote save builds a Map
// (the last row wins); order save uses find (the first row wins).
async function lockedPrices(tx: Tx, kind: Kind, docId: string) {
  const rows = await tx.$queryRaw<{ productId: string; unitPrice: string }[]>(
    documents[kind].lines(docId),
  );
  if (kind === 'quote') return new Map(rows.map((row) => [row.productId, row.unitPrice]));
  const first = new Map<string, string>();
  for (const row of rows) if (!first.has(row.productId)) first.set(row.productId, row.unitPrice);
  return first;
}

export async function promotionPreview(
  actor: Actor,
  raw: unknown,
): Promise<{ data: PromotionPreview }> {
  const b = object(raw),
    kind = kindOf(b.kind),
    docId = b.documentId === undefined || b.documentId === null ? null : id(b.documentId, 'เอกสาร');
  allow(actor, documents[kind].roles[docId ? 'edit' : 'create'] ?? []);
  const lines = requestedLines(b.lines),
    promotionId = id(b.promotionId, 'โปรโมชัน');
  return getPrismaClient().$transaction(
    async (tx) => {
      await tx.$executeRaw(Prisma.sql`SET TRANSACTION READ ONLY`);
      let locked = new Map<string, string>();
      if (docId) {
        const doc = (
          await tx.$queryRaw<{ customerId: string | null; createdById: string | null }[]>(
            documents[kind].header(docId),
          )
        )[0];
        if (!doc) throw new RecordError(404, documents[kind].missing);
        if (isSeller(actor.roleId) && doc.createdById !== actor.id)
          throw new RecordError(403, documents[kind].notOwner);
        locked = await lockedPrices(tx, kind, docId);
      } else {
        const customerId = id(b.customerId, 'ลูกค้า');
        const customer = await tx.$queryRaw<{ id: string }[]>(
          Prisma.sql`SELECT id FROM customers WHERE id=${customerId}::uuid AND deleted_at IS NULL`,
        );
        if (!customer[0]) throw new RecordError(400, 'ไม่พบลูกค้า');
        await assertCustomerInScope(tx, actor, customerId);
      }
      const paid: PaidLine[] = [];
      let subtotal = new Prisma.Decimal(0);
      for (const line of lines) {
        const product = await saleProduct(tx, line.productId, false);
        const { price, discount } = linePrice(
          product,
          line.quantity,
          locked.get(line.productId),
          line.discount,
        );
        paid.push({
          productId: product.id,
          quantity: line.quantity,
          unitPrice: price.toFixed(2),
          discount: discount.toFixed(2),
        });
        subtotal = subtotal.add(price.mul(line.quantity)).sub(discount);
      }
      const { promotion, products } = await loadPromotion(tx, promotionId, false);
      const result = computePromotion(promotion, products, paid);
      const gifts =
        result.reached && promotion.rewardType === 'ของแถม'
          ? (await promotionGifts(tx, promotionId)).map((gift) => ({
              productId: gift.productId,
              productName: gift.productName,
              quantity: gift.quantity,
            }))
          : [];
      return {
        data: {
          promotion: {
            code: promotion.code,
            name: promotion.name,
            minType: promotion.minType,
            minValue: promotion.minValue,
            rewardType: promotion.rewardType,
            discountValue: promotion.discountValue,
          },
          reached: result.reached,
          shortBy: result.shortBy,
          eligibleValue: result.eligibleValue.toFixed(2),
          eligibleQuantity: result.eligibleQuantity,
          billDiscount: result.billDiscount.toFixed(2),
          gifts,
          lines: paid.map((line) => ({ productId: line.productId, unitPrice: line.unitPrice })),
          subtotal: subtotal.toFixed(2),
          amount: Prisma.Decimal.max(subtotal.sub(result.billDiscount), 0).toFixed(2),
        },
      };
    },
    { isolationLevel: 'RepeatableRead', ...TRANSACTION_LIMITS },
  );
}
