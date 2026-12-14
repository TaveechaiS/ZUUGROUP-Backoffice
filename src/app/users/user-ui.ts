import { roleSelectable } from '@/config/project-scope';

export const roles = [
  ['ADMIN', 'Admin'],
  ['SALES', 'Sales'],
  ['SUPERVISOR', 'Supervisor (หัวหน้าทีม)'],
  ['MANAGER', 'Manager'],
  ['CEO', 'CEO (ประธานเจ้าหน้าที่บริหาร)'],
  ['ACCOUNTING_CFO', 'Accounting & CFO'],
] as const;

/** Role choices when creating a user or changing a role (PROJECT_SCOPE=book hides ACCOUNTING_CFO). */
export function selectableRoles() {
  return roles.filter(([id]) => roleSelectable(id));
}

export function userPath(employeeCode: string) {
  return `/users/${encodeURIComponent(employeeCode)}`;
}
