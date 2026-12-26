import { Banknote, FileText, PenLine, Scissors, Wallet, type LucideIcon } from 'lucide-react';

/*
 * The roadmap: one list for the home page ("Coming soon.") and /roadmap.
 * When a tool is ready, move it from UPCOMING to the top of SHIPPED.
 */

export type Upcoming = {
  id: string;
  name: string;
  description: string;
  progress: number;
  icon: LucideIcon;
};

/** Keep it short, and `progress` honest: 0 = not started, 34+ = being made, 67+ = being tested. */
export const UPCOMING: Upcoming[] = [
  {
    id: 'pdf-to-word',
    name: 'PDF to Word',
    description: 'Turn a PDF into a Word file you can edit.',
    progress: 35,
    icon: FileText,
  },
  {
    id: 'crypto-portfolio',
    name: 'Wealth Tracker',
    description:
      'See all your money and crypto in one place. We don’t collect your data.',
    progress: 40,
    icon: Wallet,
  },
  {
    id: 'pdf-toolkit',
    name: 'PDF Toolkit',
    description: 'Split PDFs, sign them and fill in forms. Nothing is uploaded.',
    progress: 0,
    icon: PenLine,
  },
  {
    id: 'video-trimmer',
    name: 'Video Trimmer & Compressor',
    description: 'Cut videos and make them smaller, right in your browser.',
    progress: 0,
    icon: Scissors,
  },
  {
    id: 'invoice-maker',
    name: 'Invoice Maker',
    description: 'Make a clean invoice and download it as a PDF.',
    progress: 0,
    icon: Banknote,
  },
];

/** Roadmap columns: each covers a third of the track; the flag at the end is launch. */
export const STAGES = ['Planning', 'Making', 'Testing'];
export const stageOf = (progress: number) =>
  STAGES[
    Math.min(Math.floor(progress / (100 / STAGES.length)), STAGES.length - 1)
  ];

/** What came out lately, newest first. */
export const SHIPPED: { title: string; toolId: string }[] = [
  { title: 'Compression Tool', toolId: 'compression-tool' },
  { title: 'Diff Checker', toolId: 'diff-checker' },
  { title: 'Data Converter', toolId: 'parquet-converter' },
  { title: 'Word to PDF', toolId: 'word-to-pdf' },
  { title: 'Merge PDF', toolId: 'merge-pdf' },
  { title: 'GIF Maker', toolId: 'image-to-gif' },
];
