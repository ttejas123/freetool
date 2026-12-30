import { Newsreader } from 'next/font/google';
import localFont from 'next/font/local';

/** The portfolio pages' own type: Switzer (from Fontshare) and Newsreader italic for the accent words. */
const switzer = localFont({
  src: [
    { path: '../../fonts/Switzer-400.woff2', weight: '400' },
    { path: '../../fonts/Switzer-500.woff2', weight: '500' },
    { path: '../../fonts/Switzer-600.woff2', weight: '600' },
  ],
  variable: '--font-switzer',
  display: 'swap',
});
const newsreader = Newsreader({ subsets: ['latin'], weight: '400', style: 'italic', variable: '--font-newsreader', display: 'swap' });

export const folioFonts = `${switzer.variable} ${newsreader.variable}`;
