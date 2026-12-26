'use client';

// Shared create/edit form for sales orders (TASK-274) and quotations (TASK-275). Saving goes
// through the caller so the confirmation dialog, idempotency key and API call stay with each page.
import NumberInput from '@/components/ui/number-input';
import { useEffect, useRef, useState } from 'react';
import { isBookScope } from '@/config/project-scope';
import { Get, HttpError, Post } from '@/service/http';
import type {
  PromotionPage,
  PromotionPreview,
  PromotionPreviewRequest,
  PromotionRow,
} from '@/types/api/promotions';
import { conditionText, rewardText } from '@/components/promotions/promotion-form';
import type { OperationOptions } from '@/types/api/operations';
import { CloseIcon } from '@/components/icons/status-icons';
import {
  DateInput,
  FieldLabel,
  Item,
  Section,
  Totals,
  bangkokToday,
  inputClass,
  lineTotal,
  money,
  primaryButton,
  secondaryButton,
} from '@/components/sales/document-ui';

type Kind = 'order' | 'quote';
// unitPrice is the price already locked on a saved document; new lines use the current price.
type LineInput = { productId: string; quantity: string; discount: string; unitPrice?: string };
export type DocumentDraft = {
  customerId: string;
  notes: string;
  validUntil?: string;
  promotionId: string;
  lines: { productId: string; quantity: number; discount: string }[];
  idempotencyKey: string;
};
const labels: Record<Kind, { name: string; numberHint: string }> = {
  order: { name: 'คำสั่งซื้อ', numberHint: 'SO' },
  quote: { name: 'ใบเสนอราคา', numberHint: 'QT' },
};
const blankLine = (): LineInput => ({ productId: '', quantity: '1', discount: '0' });
const PREVIEW_DELAY_MS = 400;
const wholeCount = /^[1-9]\d{0,8}$/;
const moneyText = /^\d{1,10}(\.\d{1,2})?$/;

// TASK-316: the preview request for the current form, or null while it is still incomplete.
// Serialised so the effect re-runs only when something the server uses has changed.
function previewKey(
  kind: Kind,
  documentId: string | undefined,
  customerId: string,
  promotionId: string,
  lines: LineInput[],
) {
  if (!promotionId || !(customerId || documentId) || !lines.length || lines.length > 50)
    return null;
  const ids = lines.map((line) => line.productId);
  if (ids.some((id) => !id) || new Set(ids).size !== ids.length) return null;
  if (
    lines.some((line) => !wholeCount.test(line.quantity) || !moneyText.test(line.discount || '0'))
  )
    return null;
  const body: PromotionPreviewRequest = {
    kind,
    ...(documentId ? { documentId } : {}),
    customerId,
    promotionId,
    lines: lines.map((line) => ({
      productId: line.productId,
      quantity: Number(line.quantity),
      discount: line.discount || '0',
    })),
  };
  return JSON.stringify(body);
}
type PreviewResult = { key: string; data?: PromotionPreview; message?: string };
const shortText = (preview: PromotionPreview) =>
  preview.promotion.minType === 'จำนวน'
    ? `${Number(preview.shortBy).toLocaleString('th-TH')} ชิ้น`
    : `${money(preview.shortBy)} บาท`;

export default function DocumentForm({
  kind,
  documentId,
  options,
  initial,
  busy,
  error,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  kind: Kind;
  /** The saved document being edited: the preview then uses its locked prices and customer. */
  documentId?: string;
  options: OperationOptions;
  initial?: {
    code: string;
    customerId: string;
    notes: string;
    validUntil?: string | null;
    promotionId?: string | null;
    lines: LineInput[];
  };
  busy: boolean;
  error: string;
  submitLabel: string;
  onSubmit: (draft: DocumentDraft) => void;
  onCancel: () => void;
}) {
  const editing = Boolean(initial);
  const text = labels[kind];
  const [customerId, setCustomerId] = useState(initial?.customerId ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [validUntil, setValidUntil] = useState(initial?.validUntil ?? bangkokToday(30));
  // TASK-317: PROJECT_SCOPE=book has no promotions: no section, no list call, no preview call,
  // and nothing is sent on save (a document that already has one is refused by the server).
  const book = isBookScope();
  const [promotionId, setPromotionId] = useState(book ? '' : (initial?.promotionId ?? ''));
  const [promotions, setPromotions] = useState<PromotionRow[]>([]);
  const [promotionsError, setPromotionsError] = useState('');
  useEffect(() => {
    if (book) return;
    const controller = new AbortController();
    Get<PromotionPage>('/api/promotions?status=ใช้งาน&limit=100', controller.signal)
      .then((response) => setPromotions(response.data))
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        setPromotionsError(
          caught instanceof HttpError ? caught.message : 'โหลดรายการโปรโมชันไม่สำเร็จ',
        );
      });
    return () => controller.abort();
  }, [book]);
  const promotion = promotions.find((item) => item.id === promotionId);
  const [lines, setLines] = useState<LineInput[]>(
    initial?.lines.length ? initial.lines : [blankLine()],
  );
  // A retry of unchanged content reuses the key; any edit starts a new command.
  const commandKey = useRef(crypto.randomUUID());
  const touch = () => {
    commandKey.current = crypto.randomUUID();
  };
  const customer = options.customers.find((item) => item.id === customerId);
  const product = (id: string) => options.products.find((item) => item.id === id);
  const locked = new Map((initial?.lines ?? []).map((line) => [line.productId, line.unitPrice]));
  const requestKey = previewKey(kind, documentId, customerId, promotionId, lines);
  const [previewResult, setPreviewResult] = useState<PreviewResult | null>(null);
  useEffect(() => {
    if (!requestKey) return;
    let current = true;
    const timer = setTimeout(() => {
      Post<{ data: PromotionPreview }>('/api/promotion-preview', JSON.parse(requestKey))
        .then((response) => {
          if (current) setPreviewResult({ key: requestKey, data: response.data });
        })
        .catch((caught: unknown) => {
          if (!current) return;
          const known = caught instanceof HttpError && caught.status >= 400 && caught.status < 500;
          setPreviewResult({
            key: requestKey,
            message: known ? caught.message : 'คำนวณส่วนลดไม่สำเร็จ ระบบจะคำนวณอีกครั้งตอนบันทึก',
          });
        });
    }, PREVIEW_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [requestKey]);
  // Only a result for exactly the current form counts; anything older is ignored.
  const preview = requestKey && previewResult?.key === requestKey ? previewResult : null;
  const previewPending = Boolean(requestKey) && !preview;
  const serverPrices = new Map(
    (preview?.data?.lines ?? []).map((line) => [line.productId, line.unitPrice]),
  );
  const priced = lines.map((line) => ({
    quantity: Number(line.quantity || 0),
    unitPrice:
      serverPrices.get(line.productId) ??
      locked.get(line.productId) ??
      product(line.productId)?.salePrice ??
      0,
    discount: line.discount || 0,
  }));
  const billDiscount = preview?.data?.reached ? preview.data.billDiscount : 0;
  function setLine(index: number, patch: Partial<LineInput>) {
    setLines((current) => current.map((line, i) => (i === index ? { ...line, ...patch } : line)));
    touch();
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({
          customerId,
          notes,
          ...(kind === 'quote' ? { validUntil } : {}),
          promotionId,
          lines: lines.map((line) => ({
            productId: line.productId,
            quantity: Number(line.quantity),
            discount: line.discount || '0',
          })),
          idempotencyKey: commandKey.current,
        });
      }}
      aria-label={editing ? `แก้ไข${text.name} ${initial?.code}` : `สร้าง${text.name}`}
    >
      <fieldset disabled={busy} className="min-w-0 space-y-9 border-0 p-0">
        <Section title={`ข้อมูล${text.name}`} open>
          <div className="grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2">
            <label className="min-w-0">
              <FieldLabel text={`เลขที่${text.name}`} />
              <input
                value={initial?.code ?? `ออกอัตโนมัติเมื่อบันทึก (${text.numberHint}-ปี-ลำดับ)`}
                disabled
                className={inputClass}
              />
            </label>
            <label className="min-w-0">
              <FieldLabel text="ลูกค้า" required />
              <select
                required
                value={customerId}
                disabled={editing}
                onChange={(event) => {
                  setCustomerId(event.target.value);
                  touch();
                }}
                className={inputClass}
              >
                <option value="">เลือกลูกค้า</option>
                {options.customers.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.territoryName || 'ยังไม่กำหนดเขต'}
                  </option>
                ))}
              </select>
            </label>
            {kind === 'quote' && (
              <div className="min-w-0">
                <FieldLabel text="ใช้ได้ถึง" required />
                <DateInput
                  label="ใช้ได้ถึง"
                  value={validUntil}
                  min={bangkokToday()}
                  onChange={(value) => {
                    setValidUntil(value);
                    touch();
                  }}
                />
              </div>
            )}
          </div>
          {customer && (
            <dl className="m-0 mt-5 grid grid-cols-1 gap-x-8 gap-y-4 rounded-lg bg-[#f7f9fc] p-4 sm:grid-cols-2">
              <Item label="รหัสลูกค้า" value={customer.code} />
              <Item label="เขตขาย" value={customer.territoryName || 'ยังไม่กำหนดเขต'} />
            </dl>
          )}
        </Section>
        <Section title="รายการสินค้า" open>
          <div className="rounded-lg border border-[#e3e9f0] md:overflow-x-auto">
            <table className="block w-full border-collapse text-left text-sm poppins-regular text-[#344256] md:table md:min-w-[900px]">
              <thead className="hidden bg-[#f8f9fb] text-xs text-[#65758b] md:table-header-group">
                <tr>
                  <th scope="col" className="w-12 px-4 py-3 poppins-semibold">
                    #
                  </th>
                  <th scope="col" className="px-4 py-3 poppins-semibold">
                    สินค้า <span className="text-red-600">*</span>
                  </th>
                  <th scope="col" className="w-32 px-4 py-3 poppins-semibold">
                    จำนวน <span className="text-red-600">*</span>
                  </th>
                  <th scope="col" className="w-36 px-4 py-3 poppins-semibold">
                    ส่วนลด (บาท)
                  </th>
                  <th scope="col" className="w-36 px-4 py-3 text-right poppins-semibold">
                    รวม (บาท)
                  </th>
                  <th scope="col" className="w-16 px-4 py-3">
                    <span className="sr-only">ลบ</span>
                  </th>
                </tr>
              </thead>
              <tbody className="block md:table-row-group">
                {lines.map((line, index) => {
                  const selected = product(line.productId);
                  return (
                    <tr
                      key={index}
                      className="grid grid-cols-2 gap-3 border-t border-[#edf0f4] p-4 first:border-t-0 md:table-row md:p-0 md:first:border-t"
                    >
                      <td className="order-1 self-center md:table-cell md:px-4 md:py-3 md:pt-6 md:align-top">
                        <span className="md:hidden">สินค้าที่ </span>
                        {index + 1}
                      </td>
                      <td className="order-3 col-span-2 min-w-0 md:table-cell md:px-4 md:py-3 md:align-top">
                        <select
                          required
                          aria-label={`สินค้า ${index + 1}`}
                          value={line.productId}
                          onChange={(event) => setLine(index, { productId: event.target.value })}
                          className={inputClass}
                        >
                          <option value="">เลือกสินค้า</option>
                          {options.products.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name} · พร้อมขาย {item.available} {item.unit}
                            </option>
                          ))}
                        </select>
                        {selected && (
                          <p className="mt-1 text-xs text-[#718096]">
                            ราคา {money(priced[index].unitPrice)} บาท / {selected.unit} (รวม VAT)
                          </p>
                        )}
                      </td>
                      <td className="order-4 min-w-0 md:table-cell md:px-4 md:py-3 md:align-top">
                        <span className="mb-1 block text-xs text-[#65758b] md:hidden">จำนวน</span>
                        <NumberInput
                          required
                          kind="count"
                          positive
                          aria-label={`จำนวน ${index + 1}`}
                          value={line.quantity}
                          onChange={(quantity) => setLine(index, { quantity })}
                          className={`${inputClass} text-right`}
                        />
                      </td>
                      <td className="order-5 min-w-0 md:table-cell md:px-4 md:py-3 md:align-top">
                        <span className="mb-1 block text-xs text-[#65758b] md:hidden">
                          ส่วนลด (บาท)
                        </span>
                        <NumberInput
                          kind="money"
                          aria-label={`ส่วนลด ${index + 1}`}
                          value={line.discount}
                          onChange={(discount) => setLine(index, { discount })}
                          className={`${inputClass} text-right`}
                        />
                      </td>
                      <td className="order-6 col-span-2 flex justify-between poppins-medium md:table-cell md:px-4 md:py-3 md:pt-6 md:text-right md:align-top">
                        <span className="text-[#65758b] poppins-regular md:hidden">รวม (บาท)</span>
                        {money(lineTotal(priced[index]))}
                      </td>
                      <td className="order-2 text-right md:table-cell md:px-4 md:py-3 md:pt-4 md:align-top">
                        <button
                          type="button"
                          aria-label={`ลบสินค้าบรรทัด ${index + 1}`}
                          title="ลบบรรทัด"
                          disabled={lines.length === 1}
                          onClick={() => {
                            setLines((current) => current.filter((_, i) => i !== index));
                            touch();
                          }}
                          className="inline-grid h-9 w-9 place-items-center rounded-md text-red-600 hover:bg-red-50 disabled:text-[#c3cad5] disabled:hover:bg-transparent"
                        >
                          <CloseIcon className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <button
            type="button"
            onClick={() => {
              setLines((current) => [...current, blankLine()]);
              touch();
            }}
            className={`mt-4 ${secondaryButton}`}
          >
            + เพิ่มสินค้า
          </button>
          <Totals lines={priced} billDiscount={billDiscount} showBill={Boolean(promotionId)} />
        </Section>
        {!book && (
          <Section title="โปรโมชัน" open={Boolean(promotionId)}>
            <label className="block min-w-0">
              <FieldLabel text="โปรโมชันที่ใช้ (1 โปรต่อเอกสาร)" />
              <select
                value={promotionId}
                onChange={(event) => {
                  setPromotionId(event.target.value);
                  touch();
                }}
                className={inputClass}
              >
                <option value="">ไม่ใช้โปรโมชัน</option>
                {initial?.promotionId && !promotion && (
                  <option value={initial.promotionId}>โปรโมชันเดิมของเอกสารนี้</option>
                )}
                {promotions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.code} · {item.name}
                  </option>
                ))}
              </select>
            </label>
            {promotionsError && (
              <p role="alert" className="mt-3 text-sm poppins-regular text-red-600">
                โหลดรายการโปรโมชันไม่สำเร็จ: {promotionsError}
              </p>
            )}
            {promotion && (
              <p className="mt-3 text-sm text-[#53647c]">
                เงื่อนไข {conditionText(promotion)} จากสินค้าที่ร่วม {promotion.productCount} รายการ →{' '}
                {rewardText(promotion)}. ระบบตรวจเงื่อนไขอีกครั้งเมื่อบันทึก
              </p>
            )}
            {promotionId && (
              <div role="status" aria-live="polite" className="mt-3 text-sm poppins-regular">
                {!requestKey ? (
                  <p className="text-[#65758b]">
                    เลือกลูกค้าและกรอกสินค้า/จำนวนให้ครบเพื่อดูส่วนลดโปรโมชัน
                  </p>
                ) : previewPending ? (
                  <p className="text-[#65758b]">กำลังคำนวณส่วนลด…</p>
                ) : preview?.message ? (
                  <p className="text-red-600">{preview.message}</p>
                ) : preview?.data && !preview.data.reached ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-700">
                    <p className="poppins-semibold">
                      ยังไม่ถึงเงื่อนไข — ถ้าจะบันทึกตอนนี้ต้องเอาโปรโมชันออกก่อน
                    </p>
                    <p className="mt-1">ขาดอีก {shortText(preview.data)} จากสินค้าที่ร่วมรายการ</p>
                  </div>
                ) : preview?.data ? (
                  <div className="rounded-lg border border-green-200 bg-green-50 p-3 text-green-700">
                    <p className="poppins-semibold">ถึงเงื่อนไขแล้ว</p>
                    {Number(preview.data.billDiscount) > 0 && (
                      <p className="mt-1">ส่วนลดท้ายบิล {money(preview.data.billDiscount)} บาท</p>
                    )}
                    {preview.data.gifts.length > 0 && (
                      <ul className="m-0 mt-1 list-disc pl-5">
                        {preview.data.gifts.map((gift) => (
                          <li key={gift.productId}>
                            ของแถม {gift.productName} × {gift.quantity.toLocaleString('th-TH')}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : null}
              </div>
            )}
          </Section>
        )}
        <Section title="หมายเหตุ" open={Boolean(initial?.notes)}>
          <textarea
            aria-label="หมายเหตุ"
            value={notes}
            rows={3}
            onChange={(event) => {
              setNotes(event.target.value);
              touch();
            }}
            className={`${inputClass} mt-0 min-h-24 resize-y`}
          />
        </Section>
      </fieldset>
      {error && (
        <p role="alert" className="mt-6 text-sm poppins-regular text-red-600">
          {error}
        </p>
      )}
      <div className="mt-6 flex flex-wrap justify-end gap-3 border-t border-[#d9e3ee] pt-5">
        <button type="button" disabled={busy} onClick={onCancel} className={secondaryButton}>
          ยกเลิก
        </button>
        <button type="submit" disabled={busy} className={primaryButton}>
          {busy ? 'กำลังบันทึก...' : submitLabel}
        </button>
      </div>
    </form>
  );
}
