import 'server-only';
import { Prisma } from '@/generated/prisma/client';
import {
  BOOK_PROMOTION_DOCUMENT,
  BOOK_PROMOTION_UNSUPPORTED,
  isBookScope,
} from '@/config/project-scope';
import { RecordError } from '@/server/validation/records';
import { bangkokDay, id } from '@/server/operations/domain';
import type { Tx } from '@/server/operations/service';

export type PaidLine = { productId: string; quantity: number; unitPrice: string; discount: string };
export type GiftLine = {
  productId: string;
  productName: string;
  quantity: number;
  warehouseId: string;
};
export type AppliedPromotion = {
  promotionId: string;
  snapshot: Record<string, unknown>;
  billDiscount: string;
  gifts: GiftLine[];
};
export type PromotionRow = {
  code: string;
  name: string;
  status: string;
  startsOn: string;
  endsOn: string;
  minType: string;
  minValue: string;
  rewardType: string;
  discountValue: string;
};
export type PromotionResult = {
  reached: boolean;
  eligibleValue: Prisma.Decimal;
  eligibleQuantity: number;
  shortBy: string;
  billDiscount: Prisma.Decimal;
};

export function promotionIdOf(value: unknown) {
  if (value === undefined || value === null || value === '') return null;
  // TASK-317: the book has no promotions, so a quotation/order write cannot carry one.
  if (isBookScope()) throw new RecordError(400, BOOK_PROMOTION_UNSUPPORTED);
  return id(value, 'โปรโมชัน');
}

/**
 * TASK-317: in book scope a document that already carries a promotion cannot be edited or
 * converted (its bill discount and gifts could not be recomputed); approval, return, cancel and
 * completion do not call this and keep working.
 */
export function assertEditableInBookScope(documentPromotionId: string | null) {
  if (isBookScope() && documentPromotionId) throw new RecordError(409, BOOK_PROMOTION_DOCUMENT);
}

// TASK-316: the save path locks the promotion row; the read-only preview does not.
export async function loadPromotion(tx: Tx, promotionId: string, lock: boolean) {
  const today = bangkokDay();
  const promotion = (
    await tx.$queryRaw<PromotionRow[]>(
      Prisma.sql`SELECT code,name,status,starts_on::text AS "startsOn",ends_on::text AS "endsOn",min_type AS "minType",min_value::text AS "minValue",reward_type AS "rewardType",discount_value::text AS "discountValue" FROM promotions WHERE id=${promotionId}::uuid AND deleted_at IS NULL${lock ? Prisma.sql` FOR KEY SHARE` : Prisma.empty}`,
    )
  )[0];
  if (!promotion) throw new RecordError(400, 'ไม่พบโปรโมชัน');
  if (promotion.status !== 'ใช้งาน' || promotion.startsOn > today || promotion.endsOn < today)
    throw new RecordError(409, `โปรโมชัน ${promotion.code} ไม่อยู่ในช่วงใช้งาน`);
  const products = new Set(
    (
      await tx.$queryRaw<{ productId: string }[]>(
        Prisma.sql`SELECT product_id AS "productId" FROM promotion_products WHERE promotion_id=${promotionId}::uuid`,
      )
    ).map((row) => row.productId),
  );
  return { promotion, products };
}

export function promotionGifts(tx: Tx, promotionId: string) {
  return tx.$queryRaw<GiftLine[]>(
    Prisma.sql`SELECT g.product_id AS "productId",g.product_name AS "productName",g.quantity,g.warehouse_id AS "warehouseId" FROM promotion_gifts g WHERE g.promotion_id=${promotionId}::uuid ORDER BY g.product_name,g.id`,
  );
}

/** Pure condition and bill-discount maths shared by save (evaluatePromotion) and preview. */
export function computePromotion(
  promotion: PromotionRow,
  products: Set<string>,
  lines: PaidLine[],
): PromotionResult {
  const eligible = lines.filter((line) => products.has(line.productId));
  const quantity = eligible.reduce((sum, line) => sum + line.quantity, 0);
  const value = eligible.reduce(
    (sum, line) =>
      sum.add(new Prisma.Decimal(line.unitPrice).mul(line.quantity)).sub(line.discount),
    new Prisma.Decimal(0),
  );
  const byQuantity = promotion.minType === 'จำนวน';
  const reached = byQuantity
    ? quantity >= Number(promotion.minValue)
    : value.gte(promotion.minValue);
  const shortBy = reached
    ? '0'
    : byQuantity
      ? String(Number(promotion.minValue) - quantity)
      : new Prisma.Decimal(promotion.minValue).sub(value).toFixed(2);
  const billDiscount = !reached
    ? new Prisma.Decimal(0)
    : promotion.rewardType === 'ส่วนลดบาท'
      ? Prisma.Decimal.min(promotion.discountValue, value)
      : promotion.rewardType === 'ส่วนลด%'
        ? value.mul(promotion.discountValue).div(100).toDecimalPlaces(2)
        : new Prisma.Decimal(0);
  return { reached, eligibleValue: value, eligibleQuantity: quantity, shortBy, billDiscount };
}

export function notReachedMessage(promotion: PromotionRow) {
  return `ยังไม่ถึงเงื่อนไขโปรโมชัน ${promotion.code} (ต้องครบ ${
    promotion.minType === 'จำนวน'
      ? `${Number(promotion.minValue)} ชิ้น`
      : `${new Prisma.Decimal(promotion.minValue).toFixed(2)} บาท`
  } จากสินค้าที่ร่วมรายการ)`;
}

export async function evaluatePromotion(
  tx: Tx,
  promotionId: string,
  lines: PaidLine[],
): Promise<AppliedPromotion> {
  const { promotion, products } = await loadPromotion(tx, promotionId, true);
  const result = computePromotion(promotion, products, lines);
  if (!result.reached) throw new RecordError(409, notReachedMessage(promotion));
  const gifts = promotion.rewardType === 'ของแถม' ? await promotionGifts(tx, promotionId) : [];
  return {
    promotionId,
    billDiscount: result.billDiscount.toFixed(2),
    gifts,
    snapshot: {
      code: promotion.code,
      name: promotion.name,
      minType: promotion.minType,
      minValue: promotion.minValue,
      rewardType: promotion.rewardType,
      discountValue: promotion.discountValue,
      gifts: gifts.map((gift) => ({ productName: gift.productName, quantity: gift.quantity })),
    },
  };
}
