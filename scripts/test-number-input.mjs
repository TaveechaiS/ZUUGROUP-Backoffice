// TASK-315: numeric fields are text inputs (no wheel/arrow stepping) with the same value rules.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { cleanNumberText, numberPattern } from '../src/lib/number-text.ts';

// Keystroke/paste filter
assert.equal(cleanNumberText('1000', 'money'), '1000');
assert.equal(cleanNumberText('1,000.5', 'money'), '1000.5', 'thousands separators are dropped');
assert.equal(cleanNumberText(' 12.34 ', 'money'), '12.34');
assert.equal(cleanNumberText('12.', 'money'), '12.', 'a trailing dot is allowed while typing');
assert.equal(cleanNumberText('', 'money'), '', 'the field can be cleared');
assert.equal(cleanNumberText('12.345', 'money'), null, 'no third decimal place');
assert.equal(cleanNumberText('-5', 'money'), null, 'no negative sign');
assert.equal(cleanNumberText('1e3', 'money'), null, 'no exponent');
assert.equal(cleanNumberText('abc', 'money'), null);
assert.equal(cleanNumberText('12', 'count'), '12');
assert.equal(cleanNumberText('1.5', 'count'), null, 'counts are whole numbers');

// Browser pattern for a complete value (HTML compiles `pattern` with the v flag)
const matches = (kind, positive, value) =>
  new RegExp(`^(?:${numberPattern(kind, positive)})$`, 'v').test(value);
assert.equal(matches('count', true, '1'), true);
assert.equal(matches('count', true, '0'), false, 'quantity must be at least 1');
assert.equal(matches('count', true, '01'), false);
assert.equal(matches('count', false, '0'), true, 'a stock count may be 0');
assert.equal(matches('money', true, '1000'), true);
assert.equal(matches('money', true, '0.01'), true);
assert.equal(matches('money', true, '0'), false, 'amount must be more than 0');
assert.equal(matches('money', true, '0.00'), false);
assert.equal(matches('money', false, '0'), true, 'a discount may be 0');
assert.equal(matches('money', false, '12.'), false, 'a trailing dot is not a complete value');

// The component renders a text input and ignores characters that can never be valid
const source = fs.readFileSync(
  new URL('../src/components/ui/number-input.tsx', import.meta.url),
  'utf8',
);
const output = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    jsx: ts.JsxEmit.ReactJSX,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const loaded = { exports: {} };
vm.runInNewContext(output, {
  module: loaded,
  exports: loaded.exports,
  require: (name) =>
    name === 'react/jsx-runtime'
      ? { jsx: (type, props) => ({ type, props }) }
      : name === '@/lib/number-text'
        ? { cleanNumberText, numberPattern }
        : {},
});
const NumberInput = loaded.exports.default;
const changes = [];
const element = NumberInput({
  value: '',
  onChange: (v) => changes.push(v),
  kind: 'money',
  positive: true,
  'aria-label': 'x',
});
assert.equal(element.type, 'input');
assert.equal(element.props.type, 'text', 'not type="number", so the wheel cannot step the value');
assert.equal(element.props.inputMode, 'decimal');
assert.equal(element.props['aria-label'], 'x', 'other props pass through');
assert.equal(element.props.pattern, numberPattern('money', true));
element.props.onChange({ target: { value: '1000' } });
element.props.onChange({ target: { value: '999.999' } });
element.props.onChange({ target: { value: '1,250' } });
assert.deepEqual(changes, ['1000', '1250'], 'invalid text is ignored, separators are dropped');
assert.equal(
  NumberInput({ value: '', onChange: () => {}, kind: 'count' }).props.inputMode,
  'numeric',
);

// No type="number" left in app code; each former field uses the shared component
const root = new URL('../src/', import.meta.url);
const offenders = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (
      full.endsWith('.tsx') &&
      /<input[^>]*type="number"/s.test(fs.readFileSync(full, 'utf8'))
    )
      offenders.push(full);
  }
};
walk(fileURLToPath(root));
assert.deepEqual(offenders, [], 'type="number" inputs remain');
const uses = {
  'app/billing/[id]/page.tsx': 1,
  'app/stock-counts/[id]/page.tsx': 1,
  'components/expenses/expense-form.tsx': 1,
  'components/promotions/promotion-form.tsx': 3,
  'components/purchasing/purchase-form.tsx': 3,
  'components/sales/document-form.tsx': 2,
};
for (const [file, count] of Object.entries(uses)) {
  const text = fs.readFileSync(new URL(file, root), 'utf8');
  assert.equal((text.match(/<NumberInput\b/g) ?? []).length, count, `${file} NumberInput count`);
}

console.log('PASS: NumberInput is text + inputMode, keeps money/count rules, 11 fields migrated');
