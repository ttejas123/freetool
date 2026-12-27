'use client';

import { useEffect } from 'react';
import { cn } from '@/lib/utils';

/*
 * One font library for the design tools (Text Background, Text Particle, ...).
 * Web fonts come from Google Fonts in a single stylesheet, added once when a tool that uses it opens.
 * The browser only downloads a font file when that font is actually drawn.
 */

export type FontGroup = 'Clean' | 'Bold' | 'Classic' | 'Fun' | 'Code';
export type FontDef = {
  name: string;
  group: FontGroup;
  /** Google Fonts css2 family spec. Leave out for fonts that ship with the device. */
  google?: string;
  fallback: string;
};

export const FONT_LIBRARY: FontDef[] = [
  { name: 'Inter', group: 'Clean', google: 'Inter:wght@400;700;800', fallback: 'sans-serif' },
  { name: 'Poppins', group: 'Clean', google: 'Poppins:wght@400;700;800', fallback: 'sans-serif' },
  { name: 'Montserrat', group: 'Clean', google: 'Montserrat:wght@400;700;800', fallback: 'sans-serif' },
  { name: 'Space Grotesk', group: 'Clean', google: 'Space+Grotesk:wght@400;700', fallback: 'sans-serif' },
  { name: 'Helvetica', group: 'Clean', fallback: 'Arial, sans-serif' },

  { name: 'Bebas Neue', group: 'Bold', google: 'Bebas+Neue', fallback: 'Impact, sans-serif' },
  { name: 'Anton', group: 'Bold', google: 'Anton', fallback: 'Impact, sans-serif' },
  { name: 'Oswald', group: 'Bold', google: 'Oswald:wght@400;700', fallback: 'sans-serif' },
  { name: 'Archivo Black', group: 'Bold', google: 'Archivo+Black', fallback: 'sans-serif' },
  { name: 'Impact', group: 'Bold', fallback: 'Haettenschweiler, "Arial Black", sans-serif' },

  { name: 'Playfair Display', group: 'Classic', google: 'Playfair+Display:wght@400;700;800', fallback: 'Georgia, serif' },
  { name: 'DM Serif Display', group: 'Classic', google: 'DM+Serif+Display', fallback: 'Georgia, serif' },
  { name: 'EB Garamond', group: 'Classic', google: 'EB+Garamond:wght@400;700;800', fallback: 'Garamond, Georgia, serif' },
  { name: 'Abril Fatface', group: 'Classic', google: 'Abril+Fatface', fallback: 'Georgia, serif' },
  { name: 'Georgia', group: 'Classic', fallback: '"Times New Roman", serif' },

  { name: 'Pacifico', group: 'Fun', google: 'Pacifico', fallback: 'cursive' },
  { name: 'Lobster', group: 'Fun', google: 'Lobster', fallback: 'cursive' },
  { name: 'Permanent Marker', group: 'Fun', google: 'Permanent+Marker', fallback: 'cursive' },
  { name: 'Caveat', group: 'Fun', google: 'Caveat:wght@400;700', fallback: 'cursive' },
  { name: 'Righteous', group: 'Fun', google: 'Righteous', fallback: 'sans-serif' },
  { name: 'Bungee', group: 'Fun', google: 'Bungee', fallback: 'sans-serif' },
  { name: 'Press Start 2P', group: 'Fun', google: 'Press+Start+2P', fallback: 'monospace' },

  { name: 'Space Mono', group: 'Code', google: 'Space+Mono:wght@400;700', fallback: 'monospace' },
  { name: 'JetBrains Mono', group: 'Code', google: 'JetBrains+Mono:wght@400;700;800', fallback: 'monospace' },
  { name: 'Courier New', group: 'Code', fallback: 'Courier, monospace' },
];

const GROUPS: { id: FontGroup; label: string }[] = [
  { id: 'Clean', label: 'Clean' },
  { id: 'Bold', label: 'Bold' },
  { id: 'Classic', label: 'Classic' },
  { id: 'Fun', label: 'Fun' },
  { id: 'Code', label: 'Code' },
];

const byName = (name: string) => FONT_LIBRARY.find((f) => f.name === name);

/** A CSS font-family value with a sensible fallback. */
export const fontStack = (name: string) => `"${name}", ${byName(name)?.fallback ?? 'sans-serif'}`;

/** Google Fonts stylesheet for the given fonts (all web fonts when none are given), or '' if none are web fonts. */
export const googleFontsHref = (names?: string[]) => {
  const specs = FONT_LIBRARY.filter((f) => f.google && (!names || names.includes(f.name))).map((f) => `family=${f.google}`);
  return specs.length ? `https://fonts.googleapis.com/css2?${specs.join('&')}&display=swap` : '';
};

const LINK_ID = 'ft-font-library';
const addStylesheet = () => {
  if (typeof document === 'undefined' || document.getElementById(LINK_ID)) return;
  const link = document.createElement('link');
  link.id = LINK_ID;
  link.rel = 'stylesheet';
  link.href = googleFontsHref();
  document.head.appendChild(link);
};

/** Make sure a font is ready to draw on a canvas. Resolves even if it fails, so drawing never gets stuck. */
export const loadFont = async (name: string, weight = 700) => {
  addStylesheet();
  if (typeof document === 'undefined' || !document.fonts) return;
  try {
    await document.fonts.load(`${weight} 40px "${name}"`);
  } catch {
    /* draw with the fallback */
  }
};

/** Add the font stylesheet when the tool opens, so the picker can show every font. */
export const useFontLibrary = () => {
  useEffect(addStylesheet, []);
};

/** Big, easy-to-scan font tiles, each name shown in its own font, grouped by feel. */
export function FontPicker({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  useFontLibrary();
  return (
    <div className="space-y-4">
      {GROUPS.map((g) => (
        <div key={g.id}>
          <p className="mb-2 text-[13px] font-medium text-gray-500 dark:text-gray-400">{g.label}</p>
          <div className="grid grid-cols-2 gap-2">
            {FONT_LIBRARY.filter((f) => f.group === g.id).map((f) => {
              const selected = value === f.name;
              return (
                <button
                  key={f.name}
                  type="button"
                  onClick={() => onChange(f.name)}
                  aria-pressed={selected}
                  title={f.name}
                  className={cn(
                    'h-16 rounded-xl border px-3 flex items-center justify-center text-center transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-ft-purple/20',
                    selected
                      ? 'border-ft-purple bg-ft-lilac text-ft-purple dark:bg-ft-purple/20 dark:text-ft-violet'
                      : 'border-gray-200 bg-white text-ft-ink hover:border-gray-400 dark:border-white/15 dark:bg-white/5 dark:text-white',
                  )}
                >
                  <span
                    className={cn(
                      'leading-tight line-clamp-2',
                      f.name === 'Press Start 2P' ? 'text-[11px] leading-snug' : f.name.length > 12 ? 'text-base' : f.name.length > 9 ? 'text-lg' : 'text-xl',
                    )}
                    style={{ fontFamily: fontStack(f.name) }}
                  >
                    {f.name}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
