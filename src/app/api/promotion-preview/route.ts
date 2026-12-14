import { NextRequest } from 'next/server';
import { promotionPreviewHandler } from '@/server/promotions/handler';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export function POST(request: NextRequest) {
  return promotionPreviewHandler(request);
}
