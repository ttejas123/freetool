/*
 * Password protection: files encrypted here open in pdf.js (Firefox's and Chrome-compatible PDF
 * engine) with the right password only, and keep their text and metadata.
 * Run: npm run test:merge-pdf
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { encryptDocument, permissionBits } from '../engine/encrypt';

// pdf.js for Node (its "legacy" build)
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

export const openWith = async (bytes: Uint8Array, password?: string) => {
  const d = await pdfjs.getDocument({ data: new Uint8Array(bytes), password, verbosity: 0, isEvalSupported: false }).promise;
  const page = await d.getPage(1);
  const text = (await page.getTextContent()).items.map((i) => ('str' in i ? i.str : '')).join('');
  return { text, info: (await d.getMetadata()).info as Record<string, unknown>, perms: await d.getPermissions() };
};

test('AES-256 encryption: right passwords open it, wrong ones do not', async () => {
  const doc = await PDFDocument.create();
  const f = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([300, 200]).drawText('Secret hello', { x: 20, y: 100, size: 20, font: f });
  doc.setTitle('Encrypted title');
  await doc.flush();
  await encryptDocument(doc, 'open sesame', 'boss', { print: true, copy: false, edit: false });
  const bytes = await doc.save({ useObjectStreams: false });
  const raw = new TextDecoder('latin1').decode(bytes);
  assert.ok(!raw.includes('Secret hello') && !raw.includes('Encrypted title'), 'nothing readable in the file');
  assert.match(raw, /\/V 5/);
  assert.match(raw, /\/R 6/);
  assert.match(raw, /\/AESV3/);
  const ok = await openWith(bytes, 'open sesame');
  assert.equal(ok.text, 'Secret hello');
  assert.equal(ok.info.Title, 'Encrypted title');
  assert.equal((await openWith(bytes, 'boss')).text, 'Secret hello', 'the owner password opens it too');
  await assert.rejects(openWith(bytes, 'wrong'), /password/i);
  await assert.rejects(openWith(bytes), /password/i);
});

test('restrictions without an open password: opens freely, permissions are set', async () => {
  const doc = await PDFDocument.create();
  const f = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([300, 200]).drawText('Open text', { x: 20, y: 100, size: 20, font: f });
  await doc.flush();
  await encryptDocument(doc, '', '', { print: true, copy: false, edit: false });
  const res = await openWith(await doc.save({ useObjectStreams: false }));
  assert.equal(res.text, 'Open text');
  // pdf.js lists the allowed actions: print (4) and high-quality print (2048), accessibility (512); no copy (16), no modify (8)
  assert.ok(res.perms?.includes(4) && res.perms.includes(2048));
  assert.ok(!res.perms?.includes(16) && !res.perms?.includes(8));
});

test('permission bits follow the standard', () => {
  const none = permissionBits({ print: false, copy: false, edit: false });
  assert.equal(none & 3, 0, 'bits 1–2 are zero');
  assert.equal((none >>> 6) & 3, 3, 'bits 7–8 are one');
  assert.equal(none >>> 12, 0xfffff, 'bits 13–32 are one');
  assert.equal(none & (1 << 2), 0);
  const all = permissionBits({ print: true, copy: true, edit: true });
  for (const bit of [3, 4, 5, 6, 9, 11, 12]) assert.ok(all & (1 << (bit - 1)), `bit ${bit}`);
});
