import type { ChangePasswordRequest, LoginRequest } from '@/types/api/auth';
import { passwordIsValid } from './users';

const PASSWORD_FIELDS = ['currentPassword', 'newPassword', 'confirmPassword'];

/** Only the three form fields are accepted: the account always comes from the session. */
export function passwordChangeInput(
  body: unknown,
): { input: ChangePasswordRequest } | { error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    return { error: 'ข้อมูลไม่ถูกต้อง' };
  if (Object.keys(body).some((key) => !PASSWORD_FIELDS.includes(key)))
    return { error: 'ข้อมูลไม่ถูกต้อง' };
  const { currentPassword, newPassword, confirmPassword } = body as Record<string, unknown>;
  if (
    typeof currentPassword !== 'string' ||
    typeof newPassword !== 'string' ||
    typeof confirmPassword !== 'string' ||
    !currentPassword ||
    !newPassword ||
    !confirmPassword
  )
    return { error: 'กรุณากรอกรหัสผ่านให้ครบทั้งสามช่อง' };
  if (!passwordIsValid(newPassword)) return { error: 'รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร' };
  if (newPassword === currentPassword) return { error: 'รหัสผ่านใหม่ต้องไม่ซ้ำรหัสผ่านเดิม' };
  if (newPassword !== confirmPassword) return { error: 'ยืนยันรหัสผ่านใหม่ไม่ตรงกับรหัสผ่านใหม่' };
  return { input: { currentPassword, newPassword, confirmPassword } };
}
export function isLoginBody(body: unknown): body is LoginRequest {
  return Boolean(
    body &&
    typeof body === 'object' &&
    !Array.isArray(body) &&
    'email' in body &&
    typeof body.email === 'string' &&
    'password' in body &&
    typeof body.password === 'string',
  );
}
