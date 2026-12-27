'use client';

/*
 * More live previews, all drawn from the design tokens of the chosen theme: components (buttons,
 * forms, alerts), cards and navigation, charts, typography, a business card and packaging.
 * Drawn at a fixed size and scaled to the canvas, like the website preview.
 */
import React, { useEffect, useRef, useState } from 'react';
import { contrast } from '../engine/contrast';
import { cssColor } from '../engine/format';
import type { Color } from '../engine/spaces';
import type { PreviewText } from './System';

export type ShowcaseKind = 'components' | 'cards' | 'charts' | 'type' | 'card' | 'pack';
const W = 1000;
const H = 625;

const Scaled = ({ children, bg }: { children: React.ReactNode; bg: string }) => {
  const box = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(1);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setK(Math.min(e.contentRect.width / W, e.contentRect.height / H)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className="absolute inset-0 grid place-items-center overflow-hidden">
      <div style={{ width: W * k, height: H * k }} className="relative overflow-hidden rounded-[10px] ring-1 ring-black/5">
        <div style={{ width: W, height: H, transform: `scale(${k})`, transformOrigin: '0 0', background: bg }} className="absolute left-0 top-0 font-sans">
          {children}
        </div>
      </div>
    </div>
  );
};

export const Showcase = ({ kind, tokens, palette, text }: { kind: ShowcaseKind; tokens: Map<string, Color>; palette: Color[]; text: PreviewText }) => {
  const fallback: Record<string, string> = { 'bg.page': '#fafafa', 'bg.surface': '#ffffff', 'bg.subtle': '#f1f1f4', 'text.default': '#18181b', 'text.muted': '#52525b', 'text.link': '#4338ca', 'border.default': '#e4e4e7', 'border.strong': '#71717a' };
  const T = (k: string) => {
    const c = tokens.get(k);
    return c ? cssColor(c) : (fallback[k] ?? '#888888');
  };
  const C = (k: string) => tokens.get(k);
  const ratio = (a: string, b: string) => (C(a) && C(b) ? contrast(C(a)!, C(b)!).toFixed(1) : '–');
  const btn = (k: 'primary' | 'secondary', state: 'default' | 'hover' | 'active' = 'default') => ({ background: T(`${k}.${state === 'default' ? 'default' : state}`) || T(`${k}.default`), color: T(`${k}.on`) });
  const series = palette.length >= 3 ? palette.map(cssColor) : [T('primary.default'), T('secondary.default'), T('accent.default')];
  const page = T('bg.page');
  const box: React.CSSProperties = { background: T('bg.surface'), border: `1px solid ${T('border.default')}`, borderRadius: 16 };

  if (kind === 'components')
    return (
      <Scaled bg={page}>
        <div className="p-10 grid grid-cols-2 gap-8" style={{ color: T('text.default') }}>
          <div style={box} className="p-6">
            <p className="text-[13px] font-semibold uppercase tracking-wide mb-4" style={{ color: T('text.muted') }}>Buttons</p>
            <div className="flex flex-wrap gap-3 items-center">
              <span className="px-5 h-11 rounded-xl grid place-items-center text-[15px] font-semibold" style={btn('primary')}>Primary</span>
              <span className="px-5 h-11 rounded-xl grid place-items-center text-[15px] font-semibold" style={btn('primary', 'hover')}>Hover</span>
              <span className="px-5 h-11 rounded-xl grid place-items-center text-[15px] font-semibold" style={btn('primary', 'active')}>Pressed</span>
              <span className="px-5 h-11 rounded-xl grid place-items-center text-[15px] font-semibold" style={{ ...btn('primary'), outline: `3px solid ${T('focus.ring')}`, outlineOffset: 3 }}>Focused</span>
            </div>
            <div className="mt-4 flex flex-wrap gap-3 items-center">
              <span className="px-5 h-11 rounded-xl grid place-items-center text-[15px] font-semibold" style={btn('secondary')}>Secondary</span>
              <span className="px-5 h-11 rounded-xl grid place-items-center text-[15px] font-semibold" style={{ border: `1.5px solid ${T('border.strong')}`, color: T('text.default') }}>Outline</span>
              <span className="px-5 h-11 rounded-xl grid place-items-center text-[15px] font-semibold" style={{ background: T('disabled.bg'), color: T('disabled.text') }}>Disabled</span>
              <span className="px-3 h-11 grid place-items-center text-[15px] font-semibold underline" style={{ color: T('text.link') }}>Link</span>
            </div>
          </div>
          <div style={box} className="p-6">
            <p className="text-[13px] font-semibold uppercase tracking-wide mb-4" style={{ color: T('text.muted') }}>Form</p>
            <label className="block text-[14px] font-medium mb-1.5">Email</label>
            <div className="h-11 rounded-xl px-3 flex items-center text-[15px]" style={{ border: `1.5px solid ${T('border.strong')}`, color: T('text.muted'), background: T('bg.surface') }}>you@example.com</div>
            <label className="block text-[14px] font-medium mt-4 mb-1.5">Password</label>
            <div className="h-11 rounded-xl px-3 flex items-center text-[15px]" style={{ border: `2px solid ${T('focus.ring')}`, boxShadow: `0 0 0 4px ${T('primary.subtle')}` }}>••••••••</div>
            <label className="block text-[14px] font-medium mt-4 mb-1.5">Username</label>
            <div className="h-11 rounded-xl px-3 flex items-center text-[15px]" style={{ border: `2px solid ${T('error.default')}` }}>a</div>
            <p className="mt-1 text-[13px]" style={{ color: T('error.text') }}>At least 3 characters.</p>
            <div className="mt-4 flex items-center gap-6 text-[14px]">
              <span className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-md grid place-items-center text-[12px]" style={btn('primary')}>✓</span> Remember me
              </span>
              <span className="flex items-center gap-2">
                <span className="w-10 h-6 rounded-full p-0.5 flex justify-end" style={{ background: T('primary.default') }}>
                  <span className="w-5 h-5 rounded-full" style={{ background: T('primary.on') }} />
                </span>
                Alerts on
              </span>
            </div>
          </div>
          <div className="col-span-2 grid grid-cols-4 gap-4">
            {(['success', 'warning', 'error', 'info'] as const).map((k) => (
              <div key={k} className="rounded-xl p-4" style={{ background: T(`${k}.subtle`), border: `1px solid ${T(`${k}.default`)}` }}>
                <p className="text-[15px] font-semibold" style={{ color: T(`${k}.text`) }}>{{ success: 'Saved', warning: 'Check this', error: 'Something failed', info: 'Good to know' }[k]}</p>
                <p className="text-[13px] mt-1" style={{ color: T(`${k}.text`) }}>
                  {ratio(`${k}.text`, `${k}.subtle`)}:1 contrast
                </p>
              </div>
            ))}
          </div>
        </div>
      </Scaled>
    );

  if (kind === 'cards')
    return (
      <Scaled bg={page}>
        <div className="h-16 px-8 flex items-center gap-8" style={{ background: T('bg.surface'), borderBottom: `1px solid ${T('border.default')}`, color: T('text.default') }}>
          <span className="flex items-center gap-2 text-[18px] font-bold">
            <span className="w-7 h-7 rounded-lg" style={{ background: T('primary.default') }} />
            {text.brand}
          </span>
          {['Home', 'Explore', 'Saved', 'Settings'].map((l, i) => (
            <span key={l} className="text-[15px] font-medium h-16 grid place-items-center" style={i === 1 ? { color: T('text.default'), boxShadow: `inset 0 -3px 0 ${T('primary.default')}` } : { color: T('text.muted') }}>
              {l}
            </span>
          ))}
          <span className="ml-auto px-4 h-9 rounded-lg grid place-items-center text-[14px] font-semibold" style={btn('primary')}>New</span>
        </div>
        <div className="p-8" style={{ color: T('text.default') }}>
          <p className="text-[13px]" style={{ color: T('text.muted') }}>
            Home / <span style={{ color: T('text.default') }}>Explore</span>
          </p>
          <div className="mt-2 flex items-center gap-2">
            {['All', 'Popular', 'New'].map((t, i) => (
              <span key={t} className="px-4 h-9 rounded-full grid place-items-center text-[14px] font-medium" style={i === 0 ? { background: T('primary.subtle'), color: T('text.link') } : { background: T('bg.subtle'), color: T('text.muted') }}>
                {t}
              </span>
            ))}
          </div>
          <div className="mt-6 grid grid-cols-3 gap-6">
            {[0, 1, 2].map((i) => (
              <div key={i} style={box} className="overflow-hidden">
                <div className="h-36" style={{ background: `linear-gradient(135deg, ${series[i % series.length]}, ${series[(i + 1) % series.length]})` }} />
                <div className="p-5">
                  <span className="text-[12px] font-semibold px-2 py-0.5 rounded-full" style={{ background: T(['success', 'info', 'warning'][i] + '.subtle'), color: T(['success', 'info', 'warning'][i] + '.text') }}>{['Open', 'New', 'Few left'][i]}</span>
                  <p className="mt-3 text-[18px] font-semibold">{['Morning studio', 'City walk', 'Weekend market'][i]}</p>
                  <p className="mt-1 text-[14px] leading-relaxed" style={{ color: T('text.muted') }}>A short line about this card so you can judge the muted text.</p>
                  <div className="mt-4 flex items-center justify-between">
                    <span className="text-[14px] font-semibold underline" style={{ color: T('text.link') }}>Details</span>
                    <span className="px-4 h-9 rounded-lg grid place-items-center text-[14px] font-semibold" style={btn(i === 0 ? 'primary' : 'secondary')}>Book</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Scaled>
    );

  if (kind === 'charts') {
    const bars = [62, 88, 45, 72, 95, 58];
    const lines = [
      [20, 35, 30, 50, 46, 64, 70],
      [10, 22, 28, 26, 40, 38, 52],
      [30, 28, 36, 32, 30, 44, 40],
    ];
    const shares = [38, 24, 18, 12, 8];
    let acc = 0;
    return (
      <Scaled bg={page}>
        <div className="p-8 grid grid-cols-3 gap-6" style={{ color: T('text.default') }}>
          <div style={box} className="p-5 col-span-2">
            <p className="text-[16px] font-semibold">Visitors</p>
            <p className="text-[13px]" style={{ color: T('text.muted') }}>Last 7 weeks</p>
            <svg viewBox="0 0 600 220" className="mt-3 w-full">
              {[0, 1, 2, 3].map((g) => (
                <line key={g} x1="0" x2="600" y1={20 + g * 60} y2={20 + g * 60} stroke={T('border.default')} />
              ))}
              {lines.map((l, s) => (
                <polyline key={s} fill="none" stroke={series[s % series.length]} strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" points={l.map((v, i) => `${i * 100},${200 - v * 2.4}`).join(' ')} />
              ))}
            </svg>
            <div className="mt-2 flex gap-5 text-[13px]" style={{ color: T('text.muted') }}>
              {['Web', 'App', 'Shop'].map((n, i) => (
                <span key={n} className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm" style={{ background: series[i % series.length] }} />
                  {n}
                </span>
              ))}
            </div>
          </div>
          <div style={box} className="p-5">
            <p className="text-[16px] font-semibold">Share</p>
            <svg viewBox="0 0 200 200" className="mt-3 w-full">
              {shares.map((s, i) => {
                const a0 = (acc / 100) * Math.PI * 2;
                acc += s;
                const a1 = (acc / 100) * Math.PI * 2;
                const p = (a: number, r: number) => `${100 + r * Math.sin(a)},${100 - r * Math.cos(a)}`;
                return <path key={i} d={`M ${p(a0, 90)} A 90 90 0 ${s > 50 ? 1 : 0} 1 ${p(a1, 90)} L ${p(a1, 55)} A 55 55 0 ${s > 50 ? 1 : 0} 0 ${p(a0, 55)} Z`} fill={series[i % series.length]} stroke={T('bg.surface')} strokeWidth="3" />;
              })}
              <text x="100" y="108" textAnchor="middle" fontSize="24" fontWeight="700" fill={T('text.default')}>
                38%
              </text>
            </svg>
          </div>
          <div style={box} className="p-5 col-span-3">
            <p className="text-[16px] font-semibold">Sales by month</p>
            <div className="mt-4 h-40 flex items-end gap-6">
              {bars.map((b, i) => (
                <div key={i} className="flex-1 flex flex-col items-center gap-2">
                  <div className="w-full rounded-t-lg" style={{ height: `${b}%`, background: series[i % series.length] }} />
                  <span className="text-[12px]" style={{ color: T('text.muted') }}>{['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'][i]}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Scaled>
    );
  }

  if (kind === 'type')
    return (
      <Scaled bg={T('bg.surface')}>
        <div className="p-12 max-w-[820px]" style={{ color: T('text.default') }}>
          <p className="text-[13px] font-semibold uppercase tracking-[0.12em]" style={{ color: T('text.link') }}>{text.brand}</p>
          <h1 className="mt-2 text-[54px] leading-[1.05] font-bold tracking-[-0.03em]">{text.headline}</h1>
          <h2 className="mt-6 text-[26px] font-semibold tracking-[-0.02em]">A clear second heading</h2>
          <p className="mt-3 text-[18px] leading-relaxed">
            Body text sits on the surface colour. It should be easy to read for long stretches, with a <span className="underline font-medium" style={{ color: T('text.link') }}>link that stands out</span> without shouting.
          </p>
          <p className="mt-3 text-[16px] leading-relaxed" style={{ color: T('text.muted') }}>Muted text is for captions, dates and hints. It still needs enough contrast to read.</p>
          <blockquote className="mt-5 pl-4 text-[18px] italic" style={{ borderLeft: `4px solid ${T('accent.default')}` }}>
            Good colour choices disappear into the content.
          </blockquote>
          <pre className="mt-5 rounded-xl p-4 text-[14px]" style={{ background: T('bg.subtle'), color: T('text.default') }}>{`color: var(--text-default);`}</pre>
          <div className="mt-5 flex gap-3 text-[12px]" style={{ color: T('text.muted') }}>
            <span>Body {ratio('text.default', 'bg.surface')}:1</span>
            <span>Muted {ratio('text.muted', 'bg.surface')}:1</span>
            <span>Link {ratio('text.link', 'bg.surface')}:1</span>
          </div>
        </div>
      </Scaled>
    );

  if (kind === 'card') {
    const card: React.CSSProperties = { width: 420, height: 240, borderRadius: 14 };
    return (
      <Scaled bg={T('bg.subtle')}>
        <div className="h-full grid place-items-center">
          <div className="flex gap-10">
            <div style={{ ...card, background: T('primary.default'), color: T('primary.on') }} className="p-8 flex flex-col justify-between ring-1 ring-black/5">
              <span className="w-12 h-12 rounded-xl" style={{ background: T('accent.default') }} />
              <span className="text-[30px] font-bold tracking-[-0.02em]">{text.brand}</span>
            </div>
            <div style={{ ...card, background: T('bg.surface'), color: T('text.default') }} className="p-8 flex flex-col justify-between ring-1 ring-black/5">
              <div>
                <p className="text-[22px] font-bold">{text.person}</p>
                <p className="text-[14px]" style={{ color: T('text.link') }}>Creative director</p>
              </div>
              <div className="text-[13px] leading-relaxed" style={{ color: T('text.muted') }}>
                <p>+1 555 0100</p>
                <p>hello@example.com</p>
                <p>example.com</p>
              </div>
            </div>
          </div>
        </div>
      </Scaled>
    );
  }

  // packaging: a box and a pouch
  return (
    <Scaled bg={T('bg.page')}>
      <svg viewBox="0 0 1000 625" className="absolute inset-0 w-full h-full">
        <ellipse cx="380" cy="545" rx="210" ry="22" fill={T('border.default')} />
        <polygon points="230,200 430,140 560,190 360,250" fill={T('primary.hover')} />
        <polygon points="230,200 360,250 360,540 230,490" fill={T('primary.active')} />
        <polygon points="360,250 560,190 560,480 360,540" fill={T('primary.default')} />
        <polygon points="378,330 542,281 542,370 378,419" fill={T('bg.surface')} />
        <text x="460" y="352" textAnchor="middle" fontSize="30" fontWeight="800" fill={T('text.default')} transform="skewY(-16.7) translate(0 138)">
          {text.brand}
        </text>
        <polygon points="378,430 542,381 542,400 378,449" fill={T('accent.default')} />
        <ellipse cx="760" cy="545" rx="130" ry="18" fill={T('border.default')} />
        <path d="M660 210 Q760 180 860 210 L880 520 Q760 560 640 520 Z" fill={T('secondary.default')} />
        <path d="M660 210 Q760 180 860 210 L862 240 Q760 212 658 240 Z" fill={T('secondary.hover')} />
        <circle cx="760" cy="350" r="70" fill={T('bg.surface')} />
        <text x="760" y="345" textAnchor="middle" fontSize="22" fontWeight="800" fill={T('text.default')}>
          {text.brand.slice(0, 12)}
        </text>
        <text x="760" y="372" textAnchor="middle" fontSize="13" fill={T('text.muted')}>
          Small batch
        </text>
      </svg>
    </Scaled>
  );
};
