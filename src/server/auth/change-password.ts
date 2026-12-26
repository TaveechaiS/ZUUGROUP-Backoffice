import 'server-only';

import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { getRequiredEnv } from '@/lib/env';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getPrismaClient } from '@/server/db/prisma';
import { TRANSACTION_LIMITS } from '@/server/db/transaction';
import { logErrorCode } from '@/server/log-error-code';
import type { ChangePasswordRequest } from '@/types/api/auth';

export const PASSWORD_ATTEMPT_LIMIT = 5;
export const PASSWORD_ATTEMPT_WINDOW_MINUTES = 15;

export type ChangePasswordResult = { ok: true } | { ok: false; status: number; error: string };

type Actor = { id: string; roleId: string };

const fail = (status: number, error: string): ChangePasswordResult => ({
  ok: false,
  status,
  error,
});
const TOO_MANY = 'ลองถี่เกินไป กรุณารอสักครู่แล้วลองอีกครั้ง';
const UNAVAILABLE = 'ระบบเข้าสู่ระบบไม่พร้อมใช้งานชั่วคราว กรุณาลองอีกครั้ง';
const UNCONFIRMED =
  'ยืนยันผลการเปลี่ยนรหัสผ่านไม่ได้ หากรหัสเดิมใช้ไม่ได้ ให้เข้าสู่ระบบด้วยรหัสใหม่';

// Audit events never carry a password, a token or an Auth error message.
function auditData(actor: Actor, action: string, requestId: string) {
  return {
    actorUserId: actor.id,
    targetUserId: actor.id,
    actorRole: actor.roleId,
    action,
    requestId,
  };
}

/**
 * Takes one of the account's attempts before the old password is checked, so parallel
 * requests cannot pass the limit. A request that ends in FAILED gives its attempt back.
 * Returns how many attempts are left after this one, or null when none were left.
 */
async function reserveAttempt(actor: Actor, requestId: string) {
  return getPrismaClient().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${actor.id}))::text AS locked`;
    const windowStart = new Date(Date.now() - PASSWORD_ATTEMPT_WINDOW_MINUTES * 60_000);
    const changed = await tx.auditEvent.findFirst({
      where: {
        targetUserId: actor.id,
        action: 'PASSWORD_CHANGED',
        occurredAt: { gt: windowStart },
      },
      orderBy: { occurredAt: 'desc' },
      select: { occurredAt: true },
    });
    const count = (action: string) =>
      tx.auditEvent.count({
        where: {
          targetUserId: actor.id,
          action,
          occurredAt: { gt: changed?.occurredAt ?? windowStart },
        },
      });
    const used =
      (await count('PASSWORD_CHANGE_REQUESTED')) - (await count('PASSWORD_CHANGE_FAILED'));
    if (used >= PASSWORD_ATTEMPT_LIMIT) return null;
    await tx.auditEvent.create({
      data: auditData(actor, 'PASSWORD_CHANGE_REQUESTED', requestId),
    });
    return PASSWORD_ATTEMPT_LIMIT - used - 1;
  }, TRANSACTION_LIMITS);
}

// The outcome is already decided when this runs: a failed audit write must not change it.
async function record(actor: Actor, action: string, requestId: string) {
  try {
    await getPrismaClient().auditEvent.create({ data: auditData(actor, action, requestId) });
  } catch (error) {
    logErrorCode('password-audit', error);
  }
}

/**
 * Changes the password of the account signed in by the session cookie. The old password
 * is checked with a separate client that stores nothing; the change itself runs on the
 * signed-in session, so this browser stays signed in.
 */
export async function changeOwnPassword(
  actor: Actor,
  { currentPassword, newPassword }: ChangePasswordRequest,
): Promise<ChangePasswordResult> {
  const session = await createSupabaseServerClient();
  const { data, error } = await session.auth.getUser();
  const email = data.user?.email;
  if (error || !email) return fail(401, 'กรุณาเข้าสู่ระบบ');

  const requestId = randomUUID();
  const attemptsLeft = await reserveAttempt(actor, requestId);
  if (attemptsLeft === null)
    return fail(
      429,
      `กรอกรหัสผ่านเดิมผิดเกิน ${PASSWORD_ATTEMPT_LIMIT} ครั้ง กรุณารอ ${PASSWORD_ATTEMPT_WINDOW_MINUTES} นาทีแล้วลองใหม่`,
    );

  const release = async (status: number, message: string) => {
    await record(actor, 'PASSWORD_CHANGE_FAILED', requestId);
    return fail(status, message);
  };
  const verifier = createClient(
    getRequiredEnv('NEXT_PUBLIC_SUPABASE_URL'),
    getRequiredEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'),
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
  let verified = false;
  try {
    const check = await verifier.auth.signInWithPassword({ email, password: currentPassword });
    if (check.error) {
      if (check.error.status === 429) return release(429, TOO_MANY);
      if (check.error.status !== 400) return release(503, UNAVAILABLE);
      await record(actor, 'PASSWORD_CHANGE_REJECTED', requestId);
      return fail(
        400,
        attemptsLeft
          ? `รหัสผ่านเดิมไม่ถูกต้อง (ลองได้อีก ${attemptsLeft} ครั้ง)`
          : `รหัสผ่านเดิมไม่ถูกต้อง กรุณารอ ${PASSWORD_ATTEMPT_WINDOW_MINUTES} นาทีแล้วลองใหม่`,
      );
    }
    verified = true;

    const update = await session.auth.updateUser({
      password: newPassword,
      current_password: currentPassword,
    });
    if (update.error) {
      const { code, status } = update.error;
      if (code === 'same_password') return release(400, 'รหัสผ่านใหม่ต้องไม่ซ้ำรหัสผ่านเดิม');
      if (code === 'weak_password')
        return release(400, 'รหัสผ่านใหม่คาดเดาง่ายเกินไป กรุณาตั้งรหัสอื่น');
      if (status === 429) return release(429, TOO_MANY);
      logErrorCode('password-update', update.error);
      return release(503, UNCONFIRMED);
    }
    await record(actor, 'PASSWORD_CHANGED', requestId);
    return { ok: true };
  } catch (caught) {
    logErrorCode('password-change', caught);
    return release(503, verified ? UNCONFIRMED : UNAVAILABLE);
  } finally {
    // Drop the session the check created; other sessions are left to Supabase.
    try {
      await verifier.auth.signOut({ scope: 'local' });
    } catch {
      /* nothing was stored */
    }
  }
}
