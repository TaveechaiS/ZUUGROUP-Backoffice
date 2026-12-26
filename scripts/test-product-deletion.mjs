// TASK-326: delete/restore a product from its detail page. Offline: static render, no HTTP or DB.
// Run: node scripts/test-product-deletion.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const host = createRequire(import.meta.url);
const read = (file) => fs.readFileSync(file, 'utf8');
const file = 'src/app/products/[id]/product-deletion.tsx';
const exports = {};
vm.runInNewContext(
  ts.transpileModule(read(file), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText,
  {
    exports,
    require(name) {
      if (name === 'react' || name === 'react/jsx-runtime') return host(name);
      if (name === 'next/navigation') return { useRouter: () => ({}) };
      if (name === '@/components/ui/form-classes')
        return { inputClass: '', primaryButtonClass: '' };
      if (name === '@/service/http') return {};
      return { default: () => null };
    },
  },
);
const render = (product) =>
  renderToStaticMarkup(
    React.createElement(exports.default, {
      product: { id: 'x', code: 'A-1', ...product },
      onRestored: () => {},
    }),
  );
const active = render({ deletedAt: null });
assert.match(active, /<button[^>]*disabled=""[^>]*>ลบสินค้า<\/button>/);
assert.ok(!active.includes('กู้คืนสินค้า'));
const removed = render({ deletedAt: '2026-12-01T00:00:00Z', deleteReason: 'เลิกขาย' });
assert.match(removed, /<button[^>]*disabled=""[^>]*>กู้คืนสินค้า<\/button>/);
assert.ok(removed.includes('เลิกขาย'));

const source = read(file);
assert.ok(source.includes('await Delete(url, { reason: reason.trim() })'));
assert.ok(source.includes("await Update(url, { action: 'restore', reason: reason.trim() })"));
const page = read('src/app/products/[id]/page.tsx');
assert.ok(
  page.includes('{isAdmin && !editing && (\n        <ProductDeletion') ||
    page.includes('{isAdmin && !editing && (\r\n        <ProductDeletion'),
  'ADMIN only',
);
assert.ok(page.includes('{isAdmin && !product.deletedAt && ('), 'no edit on a deleted product');
const route = read('src/app/api/products/[id]/route.ts');
assert.ok(route.includes('authorizeUserManagement(request'), 'API stays ADMIN only');

console.log('PASS: product delete/restore buttons, required reason, ADMIN only (offline)');
