import { NextResponse, type NextRequest } from 'next/server';
import { hasSameOrigin } from '@/server/auth/api-authorization';
import { changeOwnPassword } from '@/server/auth/change-password';
import { getCurrentApiUser } from '@/server/auth/current-user';
import { logErrorCode } from '@/server/log-error-code';
import { passwordChangeInput } from '@/server/validation/auth';

const headers = { 'Cache-Control': 'private, no-store' };
const reply = (status: number, error: string) => NextResponse.json({ error }, { status, headers });

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) return reply(403, 'คำขอไม่ถูกต้อง');
  try {
    // Browser session only: the password is changed on the session cookie, not on a token.
    const user =
      request.headers.get('authorization') === null ? await getCurrentApiUser(request) : null;
    if (!user) return reply(401, 'กรุณาเข้าสู่ระบบ');
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return reply(400, 'ข้อมูลไม่ถูกต้อง');
    }
    const parsed = passwordChangeInput(body);
    if ('error' in parsed) return reply(400, parsed.error);
    const result = await changeOwnPassword(
      { id: user.id, roleId: user.userRole?.roleId ?? '' },
      parsed.input,
    );
    if (!result.ok) return reply(result.status, result.error);
    return NextResponse.json({ ok: true }, { headers });
  } catch (error) {
    logErrorCode('password-route', error);
    return reply(503, 'เปลี่ยนรหัสผ่านไม่สำเร็จ กรุณาลองอีกครั้ง');
  }
}
