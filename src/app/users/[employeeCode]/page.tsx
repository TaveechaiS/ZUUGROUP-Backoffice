'use client';
import UserTerritoryPicker from '@/components/ui/user-territory-picker';

import { useRef, useState, type FormEvent } from 'react';
import { useRouteData } from '@/components/ui/route-data';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { roles, selectableRoles, userPath } from '../user-ui';
import { canHaveTerritory } from '@/config/roles';
import { Update, Delete } from '@/service/http';
import SuccessAlertComponent from '@/components/ui/success-alert-component';
import ConfirmationDialog from '@/components/ui/confirmation-dialog';
import StatusBadge from '@/components/ui/status-badge';
import { inputClass, primaryButtonClass, secondaryButtonClass } from '@/components/ui/form-classes';

export default function Page() {
  const data = useRouteData();
  const initialUser = data.user!;
  const actorId = data.actorId!;
  const router = useRouter();
  const mutationLock = useRef(false);
  const [deleteReason, setDeleteReason] = useState<string | null>(null);
  const [pendingProfile, setPendingProfile] = useState<Record<string, FormDataEntryValue> | null>(
    null,
  );
  const [territoryId, setTerritoryId] = useState(initialUser.territoryId ?? '');
  const [user, setUser] = useState(initialUser);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [nextPath, setNextPath] = useState('');
  const isSelf = user.id === actorId;

  async function submit(body: Record<string, unknown>, success: string) {
    if (mutationLock.current || message) return false;
    mutationLock.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    setNextPath('');
    try {
      if (body.action === 'delete') await Delete(`/api/users/${user.id}`, { reason: body.reason });
      else await Update(`/api/users/${user.id}`, body);
      setMessage(success);
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'เกิดข้อผิดพลาด');
      return false;
    } finally {
      mutationLock.current = false;
      setBusy(false);
    }
  }

  async function editProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutationLock.current || message || pendingProfile) return;
    const data = Object.fromEntries(new FormData(event.currentTarget).entries());
    setPendingProfile(data);
  }

  async function confirmProfile() {
    if (mutationLock.current || message || !pendingProfile) return;
    const data = pendingProfile;
    const employeeCode = String(data.employeeCode).trim();
    const ok = await submit({ action: 'profile', ...data }, 'แก้ข้อมูลบัญชีแล้ว');
    setPendingProfile(null);
    if (!ok) return;
    if (employeeCode !== user.employeeCode) setNextPath(userPath(employeeCode));
    setUser((current) => ({
      ...current,
      employeeCode,
      name: String(data.name).trim(),
      email: String(data.email).trim().toLowerCase(),
      team: String(data.team).trim(),
      territoryId: String(data.territoryId ?? current.territoryId ?? '') || null,
    }));
  }

  async function changeRole(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const roleId = String(new FormData(event.currentTarget).get('roleId'));
    if (await submit({ action: 'role', roleId }, 'เปลี่ยนบทบาทแล้ว')) {
      setUser((current) => ({
        ...current,
        userRole: {
          roleId,
          role: {
            name:
              roles.find(([id]) => id === roleId)?.[1] ??
              current.userRole?.role.name ??
              'ยังไม่มีบทบาท',
          },
        },
      }));
    }
  }

  async function changeStatus() {
    const status = user.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    if (
      await submit(
        { action: 'status', status },
        status === 'SUSPENDED' ? 'ระงับการใช้งานแล้ว' : 'เปิดใช้งานแล้ว',
      )
    ) {
      setUser((current) => ({ ...current, status }));
    }
  }

  async function resetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const password = String(new FormData(form).get('password') ?? '');
    if (await submit({ action: 'password', password }, 'ตั้งรหัสผ่านใหม่แล้ว')) form.reset();
  }

  async function changeDeletion(event: FormEvent<HTMLFormElement>, action: 'delete' | 'restore') {
    event.preventDefault();
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim();
    if (!reason) {
      setError('กรุณาระบุเหตุผล');
      return;
    }
    if (busy || message || deleteReason !== null) return;
    if (action === 'delete') {
      setDeleteReason(reason);
      return;
    }
    await completeDeletion(action, reason);
  }

  async function completeDeletion(action: 'delete' | 'restore', reason: string) {
    if (mutationLock.current || message) return;
    if (
      await submit(
        { action, reason },
        action === 'delete' ? 'ลบผู้ใช้งานแล้ว' : 'กู้คืนผู้ใช้งานแล้ว',
      )
    ) {
      setNextPath('/users');
    }
    setDeleteReason(null);
  }

  return (
    <section
      className="flex min-w-0 w-full flex-1 flex-col gap-6 px-4 py-6 md:px-6 md:py-8"
      aria-label={`จัดการผู้ใช้งาน ${user.name}`}
    >
      <ConfirmationDialog
        isOpen={pendingProfile !== null}
        variant="primary"
        title="บันทึกการแก้ไขข้อมูลผู้ใช้งาน?"
        description={`ยืนยันบันทึกข้อมูลบัญชี ${user.name} หากยกเลิกข้อมูลในฟอร์มจะยังอยู่`}
        confirmLabel="ยืนยันบันทึก"
        busyLabel="กำลังบันทึก..."
        busy={busy}
        onCancel={() => setPendingProfile(null)}
        onConfirm={() => void confirmProfile()}
      />
      <ConfirmationDialog
        isOpen={deleteReason !== null}
        title={`ลบผู้ใช้งาน ${user.name}?`}
        description="บัญชีจะถูกซ่อนจากรายชื่อและเข้าสู่ระบบไม่ได้ Admin สามารถกู้คืนได้ภายหลัง"
        busy={busy}
        onCancel={() => setDeleteReason(null)}
        onConfirm={() => {
          if (deleteReason !== null) void completeDeletion('delete', deleteReason);
        }}
      />
      <SuccessAlertComponent
        title={message}
        isOpen={Boolean(message)}
        onClose={() => {
          setMessage('');
          if (nextPath) {
            const path = nextPath;
            setNextPath('');
            router.replace(path);
          }
          router.refresh();
        }}
      />
      <div>
        <Link href="/users" className="text-sm text-[#1a58a7] hover:underline">
          ← กลับไปรายชื่อผู้ใช้งาน
        </Link>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <h2 className="text-lg poppins-semibold text-[#344256]">{user.name}</h2>
          <StatusBadge
            value={
              user.deletedAt ? 'ลบแล้ว' : user.status === 'ACTIVE' ? 'ใช้งานอยู่' : 'ระงับการใช้งาน'
            }
          />
        </div>
        <p className="mt-1 text-sm text-[#718096]">
          {user.email} · {user.employeeCode} · เข้าสู่ระบบล่าสุด: {formatDate(user.lastLoginAt)}
        </p>
      </div>
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {isSelf && !user.deletedAt && (
        <p className="rounded-lg bg-[#eff5fc] p-3 text-sm text-[#174a8b]">
          บัญชีที่กำลังใช้งานไม่สามารถระงับ ลบ หรือเปลี่ยนบทบาทของตัวเองได้ ให้ Admin
          อีกบัญชีดำเนินการ
        </p>
      )}
      {user.deletedAt ? (
        <div className="grid max-w-3xl gap-5">
          <div className="rounded-lg border border-[#d9e3ee] p-4 md:p-6">
            <h3 className="text-base poppins-semibold text-[#1a58a7]">ข้อมูลการลบ</h3>
            <dl className="mt-4 grid gap-3 text-sm text-[#526176]">
              <div>
                <dt className="poppins-medium">ลบเมื่อ</dt>
                <dd>{formatDate(user.deletedAt)}</dd>
              </div>
              <div>
                <dt className="poppins-medium">ลบโดย</dt>
                <dd>
                  {user.deletedByUser
                    ? `${user.deletedByUser.name} (${user.deletedByUser.employeeCode})`
                    : 'ไม่ทราบผู้ลบ'}
                </dd>
              </div>
              <div>
                <dt className="poppins-medium">เหตุผล</dt>
                <dd className="whitespace-pre-wrap">{user.deleteReason ?? '-'}</dd>
              </div>
            </dl>
          </div>
          <form
            onSubmit={(event) => void changeDeletion(event, 'restore')}
            className="grid gap-4 rounded-lg border border-[#d9e3ee] p-4 md:p-6"
          >
            <div>
              <h3 className="text-base poppins-semibold text-[#1a58a7]">กู้คืนผู้ใช้งาน</h3>
              <p className="mt-1 text-sm text-[#718096]">กู้คืนแล้วบัญชีจะกลับไปใช้สถานะเดิม</p>
            </div>
            <Field label="เหตุผลการกู้คืน">
              <textarea
                name="reason"
                required
                maxLength={500}
                rows={3}
                className={`${inputClass} mt-1.5`}
              />
            </Field>
            <button
              disabled={busy || Boolean(message)}
              className={`${primaryButtonClass} justify-self-end`}
            >
              กู้คืนผู้ใช้งาน
            </button>
          </form>
        </div>
      ) : (
        <>
          <div className="grid max-w-5xl gap-5 lg:grid-cols-2">
            <form
              onSubmit={editProfile}
              className="grid gap-4 rounded-lg border border-[#d9e3ee] p-4 md:p-6"
            >
              <div>
                <h3 className="text-base poppins-semibold text-[#1a58a7]">ข้อมูลบัญชี</h3>
                <p className="mt-1 text-xs text-[#718096]">
                  แก้รหัสพนักงานแล้ว URL ของหน้านี้จะเปลี่ยนตาม
                </p>
              </div>
              <Field label="รหัสพนักงาน">
                <input
                  key={user.id + user.employeeCode}
                  name="employeeCode"
                  required
                  maxLength={40}
                  defaultValue={user.employeeCode}
                  className={`${inputClass} mt-1.5`}
                />
              </Field>
              <Field label="ชื่อ - นามสกุล">
                <input
                  name="name"
                  required
                  maxLength={160}
                  defaultValue={user.name}
                  className={`${inputClass} mt-1.5`}
                />
              </Field>
              <Field label="อีเมล">
                <input
                  name="email"
                  type="email"
                  required
                  defaultValue={user.email}
                  className={`${inputClass} mt-1.5`}
                />
              </Field>
              <Field label="หน่วยงาน">
                <input
                  name="team"
                  defaultValue={user.team}
                  aria-describedby="team-help"
                  className={`${inputClass} mt-1.5`}
                />
                <small id="team-help" className="mt-1.5 block text-xs poppins-regular text-[#65758b]">ไม่มีผลกับสิทธิ์ — ทีมขายกำหนดจากเขตขาย</small>
              </Field>
              {canHaveTerritory(user.userRole?.roleId) &&
                <fieldset disabled={busy || Boolean(message) || Boolean(pendingProfile)}><UserTerritoryPicker value={territoryId} onChange={setTerritoryId} initial={user.territory} /></fieldset>}
              <button
                disabled={busy || Boolean(message)}
                className={`${primaryButtonClass} justify-self-end`}
              >
                บันทึกข้อมูล
              </button>
            </form>
            <div className="grid content-start gap-5">
              <form
                onSubmit={changeRole}
                className="grid gap-4 rounded-lg border border-[#d9e3ee] p-4 md:p-6"
              >
                <h3 className="text-base poppins-semibold text-[#1a58a7]">บทบาทและสิทธิ์</h3>
                <Field label="บทบาท">
                  <select
                    key={user.userRole?.roleId}
                    name="roleId"
                    defaultValue={user.userRole?.roleId ?? ''}
                    required
                    disabled={isSelf}
                    className={`${inputClass} mt-1.5 disabled:opacity-50`}
                  >
                    {roles
                      .filter(
                        ([id]) =>
                          id === user.userRole?.roleId ||
                          selectableRoles().some(([choice]) => choice === id),
                      )
                      .map(([id, name]) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                  </select>
                </Field>
                <button
                  disabled={busy || Boolean(message) || isSelf}
                  className={`${primaryButtonClass} justify-self-end`}
                >
                  บันทึกบทบาท
                </button>
              </form>
              <div className="rounded-lg border border-[#d9e3ee] p-4 md:p-6">
                <h3 className="text-base poppins-semibold text-[#1a58a7]">สถานะบัญชี</h3>
                <p className="mt-2 text-sm text-[#718096]">
                  {user.status === 'ACTIVE'
                    ? 'ผู้ใช้นี้เข้าสู่ระบบได้'
                    : 'ผู้ใช้นี้ถูกระงับการเข้าถึง'}
                </p>
                <button
                  type="button"
                  disabled={busy || Boolean(message) || isSelf}
                  onClick={() => void changeStatus()}
                  className={`${secondaryButtonClass} mt-4`}
                >
                  {user.status === 'ACTIVE' ? 'ระงับการใช้งาน' : 'เปิดใช้งาน'}
                </button>
              </div>
              <form
                onSubmit={resetPassword}
                className="grid gap-4 rounded-lg border border-[#d9e3ee] p-4 md:p-6"
              >
                <h3 className="text-base poppins-semibold text-[#1a58a7]">ตั้งรหัสผ่านใหม่</h3>
                <Field label="รหัสผ่านใหม่ (ขั้นต่ำ 8 ตัวอักษร)">
                  <input
                    name="password"
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    className={`${inputClass} mt-1.5`}
                  />
                </Field>
                <p className="text-xs text-[#718096]">
                  ระบบไม่ส่งอีเมลหรือลิงก์ แจ้งรหัสผ่านผ่านช่องทางส่วนตัวที่ยืนยันผู้รับแล้ว
                </p>
                <button
                  disabled={busy || Boolean(message)}
                  className={`${primaryButtonClass} justify-self-end`}
                >
                  ตั้งรหัสใหม่
                </button>
              </form>
            </div>
          </div>
          <form
            onSubmit={(event) => void changeDeletion(event, 'delete')}
            className="grid max-w-5xl gap-4 rounded-lg border border-[#f2d5d1] p-4 md:p-6"
          >
            <div>
              <h3 className="text-base poppins-semibold text-[#a33c32]">ลบผู้ใช้งาน</h3>
              <p className="mt-1 text-sm text-[#718096]">
                ซ่อนจากรายชื่อปกติและปิดการเข้าถึง บัญชียังกู้คืนได้โดย Admin
              </p>
            </div>
            <Field label="เหตุผลการลบ">
              <textarea
                name="reason"
                required
                maxLength={500}
                rows={3}
                disabled={isSelf}
                className={`${inputClass} mt-1.5`}
              />
            </Field>
            <button
              disabled={busy || Boolean(message) || isSelf}
              className="justify-self-end rounded-lg border border-[#d48b84] px-5 py-2.5 text-sm poppins-medium text-[#a33c32] disabled:opacity-50"
            >
              ลบผู้ใช้งาน
            </button>
          </form>
        </>
      )}
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="text-sm poppins-medium text-[#35465d]">
      {label}
      {children}
    </label>
  );
}

const dateTime = new Intl.DateTimeFormat('th-TH-u-ca-buddhist', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Bangkok',
});
function formatDate(value: string | null): string {
  return value ? dateTime.format(new Date(value)) : 'ยังไม่เคยเข้าใช้';
}
