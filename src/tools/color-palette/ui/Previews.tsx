'use client';

/* Live previews (website, dashboard, app) drawn at a fixed size and scaled to fit. Moved unchanged from the first version. */
import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Layout, Monitor, Palette, Settings } from 'lucide-react';
import { cn } from '@/lib/utils';
import { luminance } from '../engine/contrast';
import { parseColor } from '../engine/parse';

export type PaletteRole = 'primary' | 'secondary' | 'accent' | 'surface' | 'background';
export type Preview = 'website' | 'dashboard' | 'mobile';
export interface ColorInfo {
  role: PaletteRole;
  hex: string;
}

/** Readable text for a fill. */
const ink = (hex: string) => (luminance(parseColor(hex) ?? parseColor('#000')!) < 0.45 ? '#ffffff' : '#17161c');

const DESIGN_W = 1000;
const DESIGN_H = 625;

/** Draws the preview at a fixed size and scales it to the picture box, so it looks the same on a phone and a desktop. */
export const PreviewComponent = ({ colors, activePreview }: { colors: ColorInfo[]; activePreview: Preview }) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setScale(Math.min(e.contentRect.width / DESIGN_W, e.contentRect.height / DESIGN_H)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const get = (r: PaletteRole) => colors.find((c) => c.role === r)?.hex ?? '#000000';
  const p = get('primary');
  const s = get('secondary');
  const a = get('accent');
  const surf = get('surface');
  const bg = get('background');
  const text = ink(bg);
  const surfText = ink(surf);
  const line = text === '#ffffff' ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)';
  const surfLine = surfText === '#ffffff' ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)';

  const website = (
    <div className="w-full h-full px-14 py-10 flex flex-col" style={{ backgroundColor: bg, color: text }}>
      <nav className="flex justify-between items-center">
        <div className="font-bold text-xl flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg" style={{ backgroundColor: p }} />
          Brightside
        </div>
        <div className="flex items-center gap-7 text-[15px] font-medium">
          <span className="opacity-70">Features</span>
          <span className="opacity-70">Pricing</span>
          <span className="px-5 py-2.5 rounded-full" style={{ backgroundColor: s, color: ink(s) }}>
            Sign up
          </span>
        </div>
      </nav>
      <div className="mt-16 text-center">
        <h2 className="text-[52px] leading-[1.05] font-semibold tracking-[-0.04em]">
          Level up your <span style={{ color: p }}>workflow</span> today.
        </h2>
        <p className="mt-5 text-lg opacity-75">Everything you need to build, grow and keep going.</p>
        <div className="mt-8 flex justify-center gap-3">
          <span className="px-7 py-3.5 rounded-full font-semibold" style={{ backgroundColor: p, color: ink(p) }}>
            Get started
          </span>
          <span className="px-7 py-3.5 rounded-full font-semibold border" style={{ borderColor: line }}>
            Learn more
          </span>
        </div>
      </div>
      <div className="mt-auto grid grid-cols-3 gap-5">
        {[
          { icon: Monitor, title: 'Works everywhere', body: 'Phone, tablet or laptop.', dot: a },
          { icon: Settings, title: 'Fully managed', body: 'We look after the hard parts.', dot: s },
          { icon: Layout, title: 'Ready layouts', body: 'Start from a page you like.', dot: p },
        ].map(({ icon: Icon, title, body, dot }) => (
          <div key={title} className="p-6 rounded-2xl border" style={{ backgroundColor: surf, color: surfText, borderColor: surfLine }}>
            <div className="w-10 h-10 rounded-full mb-4 grid place-items-center" style={{ backgroundColor: dot, color: ink(dot) }}>
              <Icon className="w-5 h-5" />
            </div>
            <h3 className="font-semibold mb-1">{title}</h3>
            <p className="text-sm opacity-70">{body}</p>
          </div>
        ))}
      </div>
    </div>
  );

  const dashboard = (
    <div className="w-full h-full flex" style={{ backgroundColor: bg, color: text }}>
      <div className="w-56 p-6 flex flex-col gap-2 border-r" style={{ backgroundColor: surf, color: surfText, borderColor: surfLine }}>
        <div className="font-bold text-lg mb-6 flex items-center gap-2">
          <span className="w-6 h-6 rounded-md" style={{ backgroundColor: p }} />
          Admin
        </div>
        {['Overview', 'Analytics', 'Customers', 'Messages', 'Settings'].map((item, i) => (
          <div
            key={item}
            className={cn('flex items-center gap-3 text-sm px-3 py-2.5 rounded-xl', i !== 1 && 'opacity-70')}
            style={i === 1 ? { backgroundColor: p, color: ink(p) } : {}}
          >
            <Layout className="w-4 h-4" />
            {item}
          </div>
        ))}
      </div>
      <div className="flex-1 p-8 flex flex-col gap-6">
        <div className="flex justify-between items-center">
          <h2 className="text-3xl font-semibold tracking-[-0.03em]">Analytics</h2>
          <span className="px-4 py-2 rounded-full text-sm font-semibold" style={{ backgroundColor: s, color: ink(s) }}>
            Export
          </span>
        </div>
        <div className="grid grid-cols-3 gap-5">
          {[
            ['Revenue', '$24,500', 72],
            ['New users', '1,284', 48],
            ['Orders', '312', 60],
          ].map(([label, value, w], i) => (
            <div key={label} className="p-5 rounded-2xl border" style={{ backgroundColor: surf, color: surfText, borderColor: surfLine }}>
              <div className="text-sm opacity-65 mb-1">{label}</div>
              <div className="text-2xl font-semibold">{value}</div>
              <div className="mt-4 h-2 w-full rounded-full overflow-hidden" style={{ backgroundColor: surfLine }}>
                <div className="h-full rounded-full" style={{ backgroundColor: i === 0 ? p : a, width: `${w}%` }} />
              </div>
            </div>
          ))}
        </div>
        <div className="flex-1 rounded-2xl border p-6 flex flex-col" style={{ backgroundColor: surf, color: surfText, borderColor: surfLine }}>
          <div className="font-semibold mb-4">Traffic</div>
          <div className="flex-1 flex items-end gap-3">
            {[40, 70, 45, 90, 65, 80, 50, 85, 60, 95].map((h, i) => (
              <div key={i} className="flex-1 rounded-t-lg" style={{ height: `${h}%`, backgroundColor: i % 3 === 2 ? a : i % 2 === 0 ? p : s }} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );

  const mobile = (
    <div className="w-full h-full grid place-items-center" style={{ backgroundColor: surf }}>
      <div className="w-[290px] h-[580px] rounded-[44px] border-[8px] border-[#17161c] relative overflow-hidden flex flex-col" style={{ backgroundColor: bg, color: text }}>
        <div className="absolute top-0 inset-x-0 flex justify-center">
          <div className="w-24 h-6 bg-[#17161c] rounded-b-2xl" />
        </div>
        <div className="mt-14 px-6 flex-1 flex flex-col">
          <div className="w-12 h-12 rounded-2xl mb-5 grid place-items-center" style={{ backgroundColor: p, color: ink(p) }}>
            <Palette className="w-6 h-6" />
          </div>
          <h2 className="text-2xl font-semibold tracking-[-0.03em]">Welcome back!</h2>
          <p className="text-sm opacity-65">Sign in to carry on.</p>
          <div className="mt-7 space-y-3">
            {['Email', 'Password'].map((x) => (
              <div key={x} className="h-12 rounded-xl border px-4 flex items-center text-sm" style={{ backgroundColor: surf, color: surfText, borderColor: surfLine }}>
                <span className="opacity-60">{x}</span>
              </div>
            ))}
          </div>
          <div className="mt-5 h-12 rounded-xl grid place-items-center font-semibold" style={{ backgroundColor: p, color: ink(p) }}>
            Sign in
          </div>
          <div className="mt-4 text-center text-sm" style={{ color: s === bg ? text : s }}>
            Forgot password?
          </div>
          <div className="mt-auto mb-5 p-4 rounded-2xl" style={{ backgroundColor: a, color: ink(a) }}>
            <div className="text-xs font-semibold">New here?</div>
            <div className="text-sm opacity-80">Make an account in a minute.</div>
          </div>
        </div>
        <div className="px-8 py-4 border-t flex justify-between" style={{ borderColor: line }}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="w-6 h-6 rounded-lg" style={{ backgroundColor: i === 0 ? p : text, opacity: i === 0 ? 1 : 0.25 }} />
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <div ref={boxRef} className="absolute inset-0 overflow-hidden">
      <AnimatePresence mode="wait">
        <motion.div
          key={activePreview}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="absolute left-0 top-0 origin-top-left"
          style={{ width: DESIGN_W, height: DESIGN_H, transform: `scale(${scale})` }}
        >
          {activePreview === 'website' ? website : activePreview === 'dashboard' ? dashboard : mobile}
        </motion.div>
      </AnimatePresence>
    </div>
  );
};
