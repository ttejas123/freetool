import type { BuildOptions } from './types';

export const DEFAULT_OPTIONS: BuildOptions = {
  stamps: {
    header: { on: false, text: '{title}', align: 'center' },
    footer: { on: false, text: '{file}', align: 'left' },
    numbers: { on: false, position: 'bottom-center', format: 'Page {n} of {total}', start: 1, skipFront: true },
    typo: { font: 'helvetica', bold: false, italic: false, size: 10, color: '#3a3a4a' },
    margin: 28,
    pages: '',
  },
  watermark: {
    kind: 'none',
    text: 'CONFIDENTIAL',
    typo: { font: 'helvetica', bold: true, italic: false, size: 64, color: '#5b2be0' },
    image: null,
    scale: 0.35,
    opacity: 0.15,
    angle: 45,
    position: 'center',
    tile: false,
    behind: false,
    pages: '',
  },
  contents: {
    bookmarks: true,
    keepBookmarks: true,
    toc: { on: false, title: 'Contents', numbers: true },
    separators: false,
    cover: { on: false, title: '', subtitle: '', author: '', date: '', background: '#1b1340', accent: '#c9f27a', image: null },
  },
  output: {
    fileName: 'merged.pdf',
    meta: { title: '', author: '', subject: '', keywords: '' },
    objectStreams: true,
    images: { on: false, quality: 0.75, maxSide: 2000 },
    password: { on: false, open: '', owner: '', print: true, copy: true, edit: true },
  },
  imagePages: { size: 'a4', margin: 24 },
};

export const NUMBER_FORMATS = [
  { value: 'Page {n} of {total}', label: 'Page 1 of 9' },
  { value: 'Page {n}', label: 'Page 1' },
  { value: '{n} / {total}', label: '1 / 9' },
  { value: '{n}', label: '1' },
  { value: '- {n} -', label: '- 1 -' },
  { value: 'roman', label: 'i, ii, iii' },
];
