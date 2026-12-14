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
];

/** APIs the book still reads but must not change: quotation/order forms pick promotions. */
export const BOOK_READ_ONLY_APIS = ['/api/promotions'];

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

/** True when book scope is on and the path (page or API) is outside it for this method. */
export function hiddenByScope(path: string, method = 'GET') {
  if (!isBookScope()) return false;
  const pathname = path.split(/[?#]/)[0];
  if ([...BOOK_HIDDEN_PAGES, ...BOOK_HIDDEN_APIS].some((prefix) => under(pathname, prefix)))
    return true;
  return (
    !['GET', 'HEAD'].includes(method.toUpperCase()) &&
    BOOK_READ_ONLY_APIS.some((prefix) => under(pathname, prefix))
  );
}
