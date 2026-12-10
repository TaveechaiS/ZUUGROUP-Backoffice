import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { requireActiveUser } from '@/server/auth/current-user';
import { canSeePage } from '@/config/access';
import { RouteDataProvider } from '@/components/ui/route-data';
export default async function Layout({ children }: { children: ReactNode }) {
  const user = await requireActiveUser();
  const role = user.userRole?.roleId ?? '';
  if (!canSeePage('/customers/create', role)) redirect('/customers');
  return (
    <RouteDataProvider data={{ actorId: user.id, isAdmin: role === 'ADMIN' }}>
      {children}
    </RouteDataProvider>
  );
}
