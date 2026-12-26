'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import ChevronDown from '@/components/ui/chevron-down';

export default function AccountMenu({ name, role }: { name: string; role: string }) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', closeOutside);
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      window.removeEventListener('pointerdown', closeOutside);
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  return (
    <div ref={menuRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={`เมนูบัญชีของ ${name}`}
        className="flex items-center gap-2.5 rounded-md text-left poppins-semibold hover:bg-white"
      >
        <span
          className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-white bg-[#0875bb] text-xs poppins-semibold text-white md:h-9 md:w-9"
          aria-hidden="true"
        >
          {name.slice(0, 1)}
        </span>
        <span className="hidden gap-px text-xs text-gray-900 md:grid">
          <strong>{name}</strong>
          <small className="text-xs poppins-regular text-gray-600">{role}</small>
        </span>
        <ChevronDown />
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-2 w-44 rounded-md border border-[#d7e3f0] bg-white py-1 shadow-lg">
          <Link
            href="/account/password"
            onClick={() => setOpen(false)}
            className="block px-3 py-2 text-sm poppins-regular text-[#344256] hover:bg-blue-50"
          >
            เปลี่ยนรหัสผ่าน
          </Link>
        </div>
      )}
    </div>
  );
}
