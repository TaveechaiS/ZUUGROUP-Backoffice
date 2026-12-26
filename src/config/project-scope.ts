/**
 * PROJECT_SCOPE=book (TASK-313) shows only what the project book covers. Unset = the
 * full system, unchanged. next.config.ts inlines the value at build time, so set the
 * same value for `next build` and `next start`.
 */
export function isBookScope() {
  return process.env.PROJECT_SCOPE === 'book';
}

/** Pages (and everything under them) outside the book: hidden from menus and served as not-found. */
export const BOOK_HIDDEN_PAGES = [
  '/billing',
  '/purchases',
  '/expenses',
  '/promotions',
  '/stock-counts',
  '/reports/inventory/counts',
  '/reports/finance',
  '/customers/requests',
  '/customers/dashboard',
];

/** APIs outside the book: answered with 404. */
export const BOOK_HIDDEN_APIS = [
  '/api/billing',
  '/api/purchases',
  '/api/expenses',
  '/api/stock-counts',
  '/api/reports/inventory/counts',
  '/api/reports/finance',
  '/api/customer-requests',
  '/api/customer-follow-ups',
  // TASK-317: promotions do not exist in the book, including the form preview.
  '/api/promotions',
  '/api/promotion-preview',
];

/** Said when a promotion is sent to a quotation/order write in book scope (400). */
export const BOOK_PROMOTION_UNSUPPORTED = 'โหมดนี้ไม่รองรับโปรโมชัน';
/** Said when a promotion-bound document is edited or converted in book scope (409). */
export const BOOK_PROMOTION_DOCUMENT = 'เอกสารนี้ใช้โปรโมชัน แก้ไขได้ในโหมดปกติเท่านั้น';

/** Roles that cannot be given to a user in book scope; existing users keep theirs. */
export const BOOK_HIDDEN_ROLES = ['ACCOUNTING_CFO'];

export function roleSelectable(roleId: string) {
  return !(isBookScope() && BOOK_HIDDEN_ROLES.includes(roleId));
}

/** Page roles that replace PAGE_ROLES in book scope: only Admin writes customers. */
export const BOOK_PAGE_ROLES: Record<string, string[]> = {
  '/customers/create': ['ADMIN'],
};

const under = (path: string, prefix: string) => path === prefix || path.startsWith(prefix + '/');

/** True when book scope is on and the path (page or API) is outside it. */
export function hiddenByScope(path: string) {
  if (!isBookScope()) return false;
  const pathname = path.split(/[?#]/)[0];
  return [...BOOK_HIDDEN_PAGES, ...BOOK_HIDDEN_APIS].some((prefix) => under(pathname, prefix));
}
