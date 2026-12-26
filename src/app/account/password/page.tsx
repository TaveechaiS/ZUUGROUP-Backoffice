'use client';

import { useRef, useState, type FormEvent } from 'react';
import { Post } from '@/service/http';
import { Section } from '@/components/sales/document-ui';
import SuccessAlertComponent from '@/components/ui/success-alert-component';
import { inputClass, primaryButtonClass } from '@/components/ui/form-classes';

const FIELDS = [
  { name: 'currentPassword', label: 'รหัสผ่านเดิม', autoComplete: 'current-password' },
  { name: 'newPassword', label: 'รหัสผ่านใหม่ (ขั้นต่ำ 8 ตัวอักษร)', autoComplete: 'new-password' },
  { name: 'confirmPassword', label: 'ยืนยันรหัสผ่านใหม่', autoComplete: 'new-password' },
] as const;

export default function Page() {
  const mutationLock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [changed, setChanged] = useState(false);

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutationLock.current) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const value = (name: string) => String(values.get(name) ?? '');
    const body = {
      currentPassword: value('currentPassword'),
      newPassword: value('newPassword'),
      confirmPassword: value('confirmPassword'),
    };
    if ([...body.newPassword].length < 8) return setError('รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร');
    if (body.newPassword === body.currentPassword)
      return setError('รหัสผ่านใหม่ต้องไม่ซ้ำรหัสผ่านเดิม');
    if (body.newPassword !== body.confirmPassword)
      return setError('ยืนยันรหัสผ่านใหม่ไม่ตรงกับรหัสผ่านใหม่');
    mutationLock.current = true;
    setBusy(true);
    setError('');
    try {
      await Post('/api/auth/password', body);
      form.reset();
      setChanged(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'เกิดข้อผิดพลาด');
    } finally {
      mutationLock.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="min-w-0 w-full px-4 py-6 md:px-6 md:py-8" aria-label="เปลี่ยนรหัสผ่าน">
      <SuccessAlertComponent
        title="เปลี่ยนรหัสผ่านแล้ว"
        description="ครั้งต่อไปให้เข้าสู่ระบบด้วยรหัสผ่านใหม่"
        isOpen={changed}
        onClose={() => setChanged(false)}
      />
      <form onSubmit={changePassword}>
        <fieldset disabled={busy} className="min-w-0 border-0 p-0">
          <Section title="เปลี่ยนรหัสผ่าน" open>
            <div className="grid max-w-md gap-5">
              {FIELDS.map((field) => (
                <label key={field.name} className="text-sm poppins-medium text-[#35465d]">
                  {field.label}
                  <input
                    name={field.name}
                    type="password"
                    required
                    autoComplete={field.autoComplete}
                    className={`${inputClass} mt-2`}
                  />
                </label>
              ))}
            </div>
          </Section>
        </fieldset>
        {error && (
          <p role="alert" className="mt-6 rounded bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="mt-6 flex justify-end border-t border-[#d9e3ee] pt-5">
          <button disabled={busy} className={primaryButtonClass}>
            {busy ? 'กำลังบันทึก...' : 'เปลี่ยนรหัสผ่าน'}
          </button>
        </div>
      </form>
    </section>
  );
}
