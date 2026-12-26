import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { createElement } from 'react';
import { csvCount, csvMoney, toCsv } from '../src/components/reports/csv.ts';

const columns = [
  { key: 'name', label: 'สินค้า', render: (r) => createElement('a', { href: '#' }, r.name) },
  { key: null, label: 'สถานะ', render: (r) => createElement('span', { value: r.status }) },
  { key: 'total', label: 'ยอด "รวม"', render: (r) => r.total },
];
const csv = toCsv(columns, [{ name: 'ยา A, 10mg', status: 'ใช้งาน', total: '1,250.00' }]);
assert.equal(csv, '"สินค้า","สถานะ","ยอด ""รวม"""\r\n"ยา A, 10mg","ใช้งาน","1,250.00"');
assert.equal(
  toCsv(
    [columns[2]],
    [{ total: '=HYPERLINK("x")' }, { total: '-1,250.00' }, { total: '@SUM(A1)' }],
  ),
  `"ยอด ""รวม"""\r\n"'=HYPERLINK(""x"")"\r\n"-1,250.00"\r\n"'@SUM(A1)"`,
);
// TASK-324: units get their own column; numbers have no separators, units or dashes.
assert.equal(
  toCsv(
    [
      {
        key: 'q',
        label: 'จำนวน',
        unit: true,
        render: () => '1,000 กล่อง',
        csv: (r) => csvCount(r.q),
      },
      { key: 'r', label: 'รวม', unit: true, render: () => '', csv: (r) => csvCount(r.r) },
      { key: null, label: 'ส่วนลด', render: () => '—', csv: (r) => csvMoney(r.discount) },
    ],
    [{ q: -1000, r: 5, unit: 'กล่อง', discount: null }],
  ),
  '"จำนวน","หน่วย","รวม","ส่วนลด"\r\n"-1000","กล่อง","5","0.00"',
);
// Every right-aligned (numeric) column of these reports must define its CSV value.
for (const file of ['sales-report', 'inventory-report']) {
  const path = `src/components/reports/${file}.tsx`;
  const source = ts.createSourceFile(
    path,
    readFileSync(path, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  let numeric = 0;
  const visit = (node) => {
    if (ts.isObjectLiteralExpression(node)) {
      const names = node.properties.map((p) => p.name?.getText(source));
      if (node.getText(source).includes("align: 'right'") && names.includes('align')) {
        numeric++;
        assert.ok(names.includes('csv'), `${path}: ${node.getText(source)}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.ok(numeric > 5, path);
}
console.log(
  'PASS: CSV blocks formulas, quotes commas, escapes quotes, reads link text and badge value',
);
