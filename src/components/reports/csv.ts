import { isValidElement, type ReactNode } from 'react';

type Row = Record<string, unknown>;
type Column = {
  key: string | null;
  label: string;
  render: (row: Row) => ReactNode;
  /** CSV value when the screen text is not spreadsheet-friendly (units, separators, dashes). */
  csv?: (row: Row) => string;
  /** The row's unit goes in its own "หน่วย" column after the first column that has one. */
  unit?: boolean;
};

export const csvCount = (value: unknown) => String(Number(value ?? 0));
export const csvMoney = (value: unknown) => Number(value ?? 0).toFixed(2);

function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(' ');
  if (isValidElement<{ children?: ReactNode; value?: unknown }>(node))
    return typeof node.props.value === 'string' ? node.props.value : textOf(node.props.children);
  return '';
}

const cell = (raw: string) => {
  const value = raw.replace(/\s+/g, ' ').trim();
  const safe = /^[=+\-@]/.test(value) && !/^[-+]?[\d,]+(\.\d+)?$/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
};

export function toCsv(columns: Column[], rows: Row[]) {
  const unitAt = columns.findIndex((column) => column.unit);
  const fields = columns.flatMap((column, index) => {
    const own = {
      label: column.label,
      value: column.csv ?? ((row: Row) => textOf(column.render(row))),
    };
    return index === unitAt
      ? [own, { label: 'หน่วย', value: (row: Row) => String(row.unit ?? '') }]
      : [own];
  });
  return [
    fields.map((field) => cell(field.label)).join(','),
    ...rows.map((row) => fields.map((field) => cell(field.value(row))).join(',')),
  ].join('\r\n');
}

export function downloadCsv(title: string, columns: Column[], rows: Row[]) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
  const blob = new Blob(['﻿' + toCsv(columns, rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${title}-${today}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
