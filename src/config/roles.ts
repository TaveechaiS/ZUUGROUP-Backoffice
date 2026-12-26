import { isBookScope } from './project-scope';

/**
 * Roles that sell (TASK-313): they create quotations/orders, edit only their own
 * documents and see the customers of their own sales territory. SUPERVISOR is a
 * team lead with the same document rights as SALES.
 */
export const SELLER_ROLES = ['SALES', 'SUPERVISOR'];

export function isSeller(roleId: string | null | undefined) {
  return SELLER_ROLES.includes(roleId ?? '');
}

/** Roles that may request a new customer (the request flow) when the page is in scope. */
export const CUSTOMER_REQUESTER_ROLES = [...SELLER_ROLES, 'MANAGER'];

/** Roles that write customer follow-ups; sellers only their own. */
export const FOLLOW_UP_WRITER_ROLES = ['ADMIN', 'MANAGER', ...SELLER_ROLES];

/** Roles that approve, reject or return quotations. Order approval stays MANAGER only. */
export const QUOTE_APPROVER_ROLES = ['MANAGER', 'CEO'];

/** Who may run each quotation action (src/server/quotes/service.ts). */
export const QUOTE_ACTION_ROLES: Record<string, string[]> = {
  create: [...SELLER_ROLES, 'ADMIN'],
  edit: [...SELLER_ROLES, 'MANAGER', 'ADMIN'],
  approve: QUOTE_APPROVER_ROLES,
  reject: QUOTE_APPROVER_ROLES,
  return: [...QUOTE_APPROVER_ROLES, 'ADMIN'],
  cancel: [...SELLER_ROLES, 'MANAGER', 'ADMIN'],
  convert: [...SELLER_ROLES, 'ADMIN'],
};

/** Who may run each order action (src/server/operations/service.ts). Approve = MANAGER only; complete (stock cut) = ADMIN only. */
export const ORDER_ACTION_ROLES: Record<string, string[]> = {
  create: [...SELLER_ROLES, 'ADMIN'],
  edit: [...SELLER_ROLES, 'MANAGER', 'ADMIN'],
  approve: ['MANAGER'],
  return: ['MANAGER', 'ADMIN'],
  complete: ['ADMIN'],
  cancel: [...SELLER_ROLES, 'MANAGER', 'ADMIN'],
};

/**
 * Who may run a quotation or order action in the current scope. PROJECT_SCOPE=book
 * (TASK-321): Admin does not start a sale (create a document or convert a quotation).
 */
export function documentActionRoles(table: Record<string, string[]>, action: string) {
  const roles = table[action] ?? [];
  return isBookScope() && ['create', 'convert'].includes(action)
    ? roles.filter((role) => role !== 'ADMIN')
    : roles;
}

/** Roles that see cost and gross profit. CEO is deliberately not here (TASK-313). */
export const COST_ROLES = ['ADMIN', 'ACCOUNTING_CFO'];

/** Roles that may be assigned a sales territory: members (sellers) or its manager. */
export function canHaveTerritory(roleId: string | null | undefined) {
  return isSeller(roleId) || roleId === 'MANAGER';
}
