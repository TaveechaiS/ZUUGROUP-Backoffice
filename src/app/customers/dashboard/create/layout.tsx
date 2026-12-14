import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { requireActiveUser } from '@/server/auth/current-user';
import { canSeePage } from '@/config/access';
export default async function Layout({ children }: { children: ReactNode }) {
  const user = await requireActiveUser();
  if (!canSeePage('/customers/dashboard/create', user.userRole?.roleId ?? ''))
    redirect('/customers/dashboard');
  return children;
}
