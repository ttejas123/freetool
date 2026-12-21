/** Preset palettes: background first, then four foreground colours. All original combinations. */
export interface Palette {
  name: string;
  colors: [string, string, string, string, string];
}

export const PALETTES: Palette[] = [
  { name: 'Studio', colors: ['#17161c', '#ff5a36', '#c8b6f9', '#d4fbb6', '#fcf0b6'] },
  { name: 'Lilac', colors: ['#f0ebff', '#5b2be0', '#8f73f0', '#ff5a36', '#17161c'] },
  { name: 'Paper', colors: ['#faf9f5', '#17161c', '#ff5a36', '#5b2be0', '#9ca3af'] },
  { name: 'Neon', colors: ['#0d0d12', '#d4fbb6', '#ff5a36', '#8b6cf6', '#38bdf8'] },
  { name: 'Sunset', colors: ['#2b1331', '#ff7a59', '#ffc15e', '#f25f8a', '#8c5ae8'] },
  { name: 'Ocean', colors: ['#0b1d33', '#3ab0ff', '#7ce0d3', '#f4f1de', '#ff6b6b'] },
  { name: 'Mint', colors: ['#e3fbf3', '#0f766e', '#34d399', '#f59e0b', '#134e4a'] },
  { name: 'Blush', colors: ['#ffe4ee', '#c0266d', '#ff8fab', '#5b2be0', '#ffffff'] },
  { name: 'Forest', colors: ['#16241b', '#a3d977', '#5fa35b', '#f2e8cf', '#e76f51'] },
  { name: 'Sand', colors: ['#f5ece0', '#7c5a3a', '#d08c60', '#2f4858', '#e9c46a'] },
  { name: 'Candy', colors: ['#fff7d6', '#ff5a36', '#5b2be0', '#2ec4b6', '#ff9f1c'] },
  { name: 'Mono', colors: ['#ffffff', '#17161c', '#4b5563', '#9ca3af', '#d1d5db'] },
  { name: 'Midnight', colors: ['#111827', '#e5e7eb', '#6366f1', '#f472b6', '#facc15'] },
  { name: 'Terracotta', colors: ['#fbf1e6', '#c2410c', '#9a3412', '#fdba74', '#1f2937'] },
  { name: 'Indigo', colors: ['#1e1b4b', '#a5b4fc', '#818cf8', '#fde68a', '#f0abfc'] },
  { name: 'Lemonade', colors: ['#fefce8', '#ca8a04', '#16a34a', '#f97316', '#0f172a'] },
  { name: 'Berry', colors: ['#3b0a2a', '#f9a8d4', '#fb7185', '#fef3c7', '#a78bfa'] },
  { name: 'Sky', colors: ['#e0f2fe', '#0369a1', '#38bdf8', '#f97316', '#0c4a6e'] },
  { name: 'Hazard', colors: ['#1c1917', '#facc15', '#f5f5f4', '#ef4444', '#57534e'] },
  { name: 'Sage', colors: ['#eef2e6', '#4d6b4f', '#9cb49a', '#d9a066', '#2d3a2e'] },
  { name: 'Retro', colors: ['#fdf0d5', '#e63946', '#1d3557', '#457b9d', '#f4a261'] },
  { name: 'Graphite', colors: ['#262626', '#a3a3a3', '#f5f5f5', '#737373', '#d4d4d4'] },
  { name: 'Tropic', colors: ['#063b3a', '#ffd166', '#06d6a0', '#ef476f', '#f8f9fa'] },
  { name: 'Plum', colors: ['#f5f0f7', '#6b21a8', '#c084fc', '#f97316', '#3b0764'] },
];

export const paletteAt = (i: number) => PALETTES[((i % PALETTES.length) + PALETTES.length) % PALETTES.length];
