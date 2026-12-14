// TASK-275 quotation API shapes. Status constants live in src/config/quotes.ts.
import type { PromotionSnapshot } from '@/types/api/promotions';

export type QuoteLine = {
  id: string;
  productId: string;
  productCode: string;
  productName: string;
  unit: string;
  quantity: number;
  unitPrice: string;
  discount: string;
  isGift: boolean;
};

export type QuoteRow = {
  id: string;
  code: string;
  status: string;
  displayStatus: string;
  customerId: string | null;
  customerCode: string;
  customerName: string;
  territoryName: string;
  /** Territory members with role SALES. */
  salesName: string;
  /** Territory members with role SUPERVISOR. */
  supervisorName: string;
  managerName: string;
  createdByName: string;
  createdById: string | null;
  approvedByName: string;
  returnReason: string;
  notes: string;
  amount: string;
  validUntil: string | null;
  createdAt: string;
  updatedAt: string;
  workflowManaged: boolean;
  orderId: string | null;
  orderCode: string | null;
  promotionId: string | null;
  promotion: PromotionSnapshot | null;
  billDiscount: string;
  lines?: QuoteLine[];
};

export type QuotePage = {
  data: QuoteRow[];
  pagination: { offset: number; limit: number; total: number; hasMore: boolean };
  actor: { id: string; roleId: string; name: string };
};
