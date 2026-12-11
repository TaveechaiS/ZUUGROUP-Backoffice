import 'server-only';
// TASK-316: one line-price rule for quote save, order save and the promotion preview, so the
// preview cannot drift from what a save would store.
import { Prisma } from '@/generated/prisma/client';
import { RecordError } from '@/server/validation/records';
import type { Tx } from '@/server/operations/service';

export type SaleProduct = { id: string; name: string; price: string };

/** An active product that can be sold; the save path locks it, the preview does not. */
export async function saleProduct(tx: Tx, productId: string, lock: boolean) {
  const product = (
    await tx.$queryRaw<SaleProduct[]>(
      Prisma.sql`SELECT id,name,sale_price::text AS price FROM products WHERE id=${productId}::uuid AND deleted_at IS NULL AND status='ACTIVE'${lock ? Prisma.sql` FOR KEY SHARE` : Prisma.empty}`,
    )
  )[0];
  if (!product) throw new RecordError(400, 'สินค้าไม่พร้อมขาย');
  return product;
}

/** A product already on the document keeps its locked price; otherwise today's sale price. */
export function linePrice(
  product: SaleProduct,
  quantity: number,
  lockedPrice: string | undefined,
  lineDiscount: string,
) {
  const price = new Prisma.Decimal(lockedPrice ?? product.price),
    discount = new Prisma.Decimal(lineDiscount);
  if (discount.gt(price.mul(quantity)))
    throw new RecordError(400, `ส่วนลด ${product.name} เกินราคารวมของรายการ`);
  return { price, discount };
}
