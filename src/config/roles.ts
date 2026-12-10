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

/** Roles that may be assigned a sales territory: members (sellers) or its manager. */
export function canHaveTerritory(roleId: string | null | undefined) {
  return isSeller(roleId) || roleId === 'MANAGER';
}
