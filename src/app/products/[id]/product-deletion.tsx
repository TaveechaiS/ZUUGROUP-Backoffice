'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Delete, Get, Update } from '@/service/http';
import ConfirmationDialog from '@/components/ui/confirmation-dialog';
import SuccessAlertComponent from '@/components/ui/success-alert-component';
import { inputClass, primaryButtonClass } from '@/components/ui/form-classes';
import type { ProductView } from '@/types/api/products';

/** ADMIN only: soft-delete a product, or restore a deleted one. The API asks for a reason. */
export default function ProductDeletion({
  product,
  onRestored,
}: {
  product: ProductView;
  onRestored: (latest: ProductView) => void;
}) {
  const router = useRouter();
  const lock = useRef(false);
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<'delete' | 'restore' | null>(null);
  const deleted = Boolean(product.deletedAt);

  async function run(action: 'delete' | 'restore') {
    if (lock.current || !reason.trim()) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const url = `/api/products/${product.id}`;
      if (action === 'delete') await Delete(url, { reason: reason.trim() });
      else await Update(url, { action: 'restore', reason: reason.trim() });
      setDone(action);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'ดำเนินการไม่สำเร็จ');
    } finally {
      setConfirming(false);
      lock.current = false;
      setBusy(false);
    }
  }

  async function close() {
    const action = done;
    setDone(null);
    setReason('');
    if (action === 'delete') router.push('/products');
    else {
      try {
        const latest = await Get<{ product: ProductView }>(`/api/products/${product.id}`);
        onRestored(latest.product);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : 'โหลดข้อมูลล่าสุดไม่สำเร็จ');
      }
    }
    router.refresh();
  }

  const title = deleted ? 'กู้คืนสินค้า' : 'ลบสินค้า';
  return (
    <div
      className={`rounded-lg border p-4 md:p-6 ${deleted ? 'border-blue-100' : 'border-red-100'}`}
    >
      <h3 className={`text-base poppins-semibold ${deleted ? 'text-[#1a58a7]' : 'text-red-600'}`}>
        {title}
      </h3>
      <p className="mt-2 text-sm poppins-regular text-[#65758b]">
        {deleted
          ? `สินค้านี้ถูกลบแล้ว เหตุผล: ${product.deleteReason ?? '—'}`
          : 'สินค้าจะถูกซ่อนจากรายการและเลือกใช้ในเอกสารใหม่ไม่ได้ Admin กู้คืนได้ในแท็บ ลบแล้ว'}
      </p>
      <label className="mt-4 block text-sm poppins-medium text-[#344256]">
        {deleted ? 'เหตุผลการกู้คืน' : 'เหตุผลการลบ'}
        <span aria-hidden="true" className="ml-1 text-red-600">
          *
        </span>
        <textarea
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={500}
          rows={2}
          disabled={busy}
          className={`mt-2 ${inputClass}`}
        />
      </label>
      <button
        type="button"
        disabled={busy || !reason.trim()}
        onClick={() => (deleted ? void run('restore') : setConfirming(true))}
        className={
          deleted
            ? `mt-4 ${primaryButtonClass}`
            : 'mt-4 rounded-lg bg-red-600 px-5 py-2.5 text-sm poppins-medium text-white disabled:opacity-50'
        }
      >
        {title}
      </button>
      {error && (
        <p role="alert" className="mt-4 text-sm poppins-regular text-red-600">
          {error}
        </p>
      )}
      <ConfirmationDialog
        isOpen={confirming}
        title={`ลบสินค้า ${product.code}?`}
        description={`เหตุผล: ${reason.trim()} — กู้คืนได้ภายหลัง`}
        busy={busy}
        onCancel={() => setConfirming(false)}
        onConfirm={() => void run('delete')}
      />
      <SuccessAlertComponent
        isOpen={done !== null}
        title={`${done === 'restore' ? 'กู้คืน' : 'ลบ'}สินค้า ${product.code} แล้ว`}
        onClose={() => void close()}
      />
    </div>
  );
}
