import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { hiddenByScope } from '@/config/project-scope';

const warehouses = new Set(['main', 'marketing', 'disposal']);

export default async function Layout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ warehouse: string }>;
}) {
  const { warehouse } = await params;
  // PROJECT_SCOPE=book (TASK-318): the proxy already answers 404; this covers other spellings.
  if (!warehouses.has(warehouse) || hiddenByScope('/products/stock/' + warehouse)) notFound();
  return children;
}
