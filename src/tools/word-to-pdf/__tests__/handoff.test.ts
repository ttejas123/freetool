/* Hand-off of PDF files to Merge PDF, and of a page picture to OCR. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HANDOFF_MAX_FILES, HANDOFF_TARGETS, cleanHandoff } from '../../../lib/handoff/core';

const pdf = (n = 10) => new Blob([new Uint8Array(n).fill(37)], { type: 'application/pdf' });
const now = Date.now();

test('PDF files are handed to Merge PDF with their names', () => {
  assert.equal(HANDOFF_TARGETS['merge-pdf'], '/merge-pdf/');
  assert.equal(HANDOFF_TARGETS['ocr-tool'], '/ocr-tool/');
  const h = cleanHandoff({ v: 1, from: 'word-to-pdf', to: 'merge-pdf', colors: [], files: [pdf(), pdf()], fileNames: ['a.pdf', ''], at: now }, 'merge-pdf', now);
  assert.ok(h);
  assert.equal(h.files?.length, 2);
  assert.deepEqual(h.fileNames, ['a.pdf', 'document-2.pdf']);
});

test('only PDFs are accepted as files, within the limits', () => {
  const notPdf = new Blob(['x'], { type: 'text/html' });
  assert.equal(cleanHandoff({ v: 1, from: 'x', to: 'merge-pdf', colors: [], files: [notPdf], at: now }, 'merge-pdf', now), null, 'nothing usable');
  const many = Array.from({ length: HANDOFF_MAX_FILES + 5 }, () => pdf());
  assert.equal(cleanHandoff({ v: 1, from: 'x', to: 'merge-pdf', colors: [], files: many, at: now }, 'merge-pdf', now)?.files?.length, HANDOFF_MAX_FILES);
  assert.equal(cleanHandoff({ v: 1, from: 'x', to: 'merge-pdf', colors: [], files: [pdf(0)], at: now }, 'merge-pdf', now), null, 'empty files are dropped');
  assert.equal(cleanHandoff({ v: 1, from: 'x', to: 'ocr-tool', colors: [], files: [pdf()], at: now }, 'merge-pdf', now), null, 'meant for another tool');
});

test('a page picture is handed to OCR', () => {
  const png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
  const h = cleanHandoff({ v: 1, from: 'word-to-pdf', to: 'ocr-tool', colors: [], image: png, imageName: 'page-3.png', at: now }, 'ocr-tool', now);
  assert.equal(h?.imageName, 'page-3.png');
  assert.equal(h?.files, undefined);
});
