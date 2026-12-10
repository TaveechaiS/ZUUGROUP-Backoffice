export const roles = [
  ['ADMIN', 'Admin'],
  ['SALES', 'Sales'],
  ['SUPERVISOR', 'Supervisor (หัวหน้าทีม)'],
  ['MANAGER', 'Manager'],
  ['CEO', 'CEO (ประธานเจ้าหน้าที่บริหาร)'],
  ['ACCOUNTING_CFO', 'Accounting & CFO'],
] as const;

export function userPath(employeeCode: string) {
  return `/users/${encodeURIComponent(employeeCode)}`;
}
