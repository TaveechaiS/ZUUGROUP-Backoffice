import { Prisma } from '@/generated/prisma/client';
import {
  BOOK_WAREHOUSE_CODE,
  BOOK_WAREHOUSE_UNSUPPORTED,
  isBookScope,
} from '@/config/project-scope';
import { RecordError } from '@/server/validation/records';

// TASK-318: PROJECT_SCOPE=book works with the MAIN warehouse only. None of these helpers
// filter anything in the full system.

/** SQL condition on a warehouse_id column (balances, movements): count MAIN only. */
export const mainOnly = (warehouseId: Prisma.Sql) =>
  isBookScope()
    ? Prisma.sql`AND ${warehouseId} IN (SELECT id FROM warehouses WHERE code=${BOOK_WAREHOUSE_CODE})`
    : Prisma.empty;

// A receipt belongs to the warehouse its goods were received into. The 'รับเข้า' movement is
// the only record of that; balances only say where the goods are now.
const received = (match: Prisma.Sql, warehouse: Prisma.Sql = Prisma.empty) =>
  Prisma.sql`EXISTS(SELECT 1 FROM stock_movements rm JOIN warehouses rw ON rw.id=rm.warehouse_id WHERE ${match} AND rm.kind='รับเข้า' ${warehouse})`;

// Received into MAIN, or with no receive record to judge by.
const inBook = (match: Prisma.Sql) =>
  Prisma.sql`(${received(match, Prisma.sql`AND rw.code=${BOOK_WAREHOUSE_CODE}`)} OR NOT ${received(match)})`;

/** SQL condition on a lot id: hides a lot received into another warehouse. */
export const bookLot = (lotId: Prisma.Sql) =>
  isBookScope() ? Prisma.sql`AND ${inBook(Prisma.sql`rm.lot_id=${lotId}`)}` : Prisma.empty;

/** SQL condition on a receipt id: hides a receipt with nothing received into MAIN. */
export const bookReceipt = (receiptId: Prisma.Sql) =>
  isBookScope() ? Prisma.sql`AND ${inBook(Prisma.sql`rm.source_id=${receiptId}`)}` : Prisma.empty;

/** The lot id a receipt page can be linked with: NULL when that receipt is hidden. */
export const bookLotLink = (lotId: Prisma.Sql) =>
  isBookScope()
    ? Prisma.sql`CASE WHEN ${inBook(Prisma.sql`rm.lot_id=${lotId}`)} THEN ${lotId} END`
    : lotId;

/** Rejects a request that names another warehouse (400). Empty means "not specified". */
export function assertBookWarehouseCode(code: string | null | undefined) {
  if (isBookScope() && code && code !== BOOK_WAREHOUSE_CODE)
    throw new RecordError(400, BOOK_WAREHOUSE_UNSUPPORTED);
}
