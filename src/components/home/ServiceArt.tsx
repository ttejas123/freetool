import React from 'react';
import { Check, MousePointer2, Sparkles, ShoppingCart } from 'lucide-react';

/*
 * Mini illustrations for the studio services: small mock UI scenes drawn with plain
 * shapes, in the same style as the Tools bento art (white cards, soft shadow, a slight
 * tilt that straightens on hover). Purely decorative.
 *
 * On hover each one "works": the page builds, the cart fills, the chat replies, and so on.
 * The svc-* animation classes live in index.css; --d staggers them.
 */

const tilt = 'transition-transform duration-500 ease-out';
const d = (ms: number) => ({ '--d': `${ms}ms` }) as React.CSSProperties;

const Line = ({ w, className = 'bg-gray-200', style }: { w: string; className?: string; style?: React.CSSProperties }) => (
  <span className={`block h-1.5 rounded-full ${className}`} style={{ width: w, ...style }} />
);
const Dots = () => (
  <span className="flex gap-1">
    <span className="w-1.5 h-1.5 rounded-full bg-ft-pink" />
    <span className="w-1.5 h-1.5 rounded-full bg-ft-yellow" />
    <span className="w-1.5 h-1.5 rounded-full bg-ft-lime" />
  </span>
);

/** Browser window: the page loads and builds itself section by section. */
const WebArt = () => (
  <div className={`w-[200px] bg-white rounded-lg shadow-xl overflow-hidden -rotate-3 group-hover:rotate-0 ${tilt}`}>
    <div className="relative flex items-center gap-2 px-2.5 py-2 border-b border-gray-100">
      <Dots />
      <span className="flex-1 h-3 rounded-full bg-gray-100 text-[6px] leading-3 pl-2 text-gray-400">yourbrand.com</span>
      <span className="svc-load absolute left-0 bottom-0 h-[2px] w-full bg-blue-500" />
    </div>
    <div className="p-3">
      <div className="flex items-center justify-between mb-3">
        <span className="svc-pop w-4 h-4 rounded bg-ft-ink" style={d(250)} />
        <span className="flex gap-1.5">
          {[300, 350, 400].map((ms) => (
            <span key={ms} className="svc-pop" style={d(ms)}>
              <Line w="14px" />
            </span>
          ))}
        </span>
      </div>
      <Line w="70%" className="svc-grow bg-ft-ink h-2" style={d(450)} />
      <div className="mt-1.5">
        <Line w="50%" className="svc-grow bg-gray-200" style={d(600)} />
      </div>
      <span
        className="svc-pop mt-2.5 inline-block px-2 py-0.5 rounded-full bg-ft-ink text-white text-[6px] uppercase tracking-wider"
        style={d(700)}
      >
        Get started
      </span>
      <div className="mt-3 grid grid-cols-3 gap-1.5">
        {[
          ['bg-ft-lavender', 800],
          ['bg-ft-sky', 900],
          ['bg-ft-yellow', 1000],
        ].map(([c, ms]) => (
          <span key={c} className={`svc-pop h-8 rounded ${c}`} style={d(ms as number)} />
        ))}
      </div>
    </div>
  </div>
);

/** Product card: "Add to cart" becomes "Added", the cart badge bumps from 2 to 3. */
const EcommerceArt = () => (
  <div className="relative">
    <div className={`w-[130px] bg-white rounded-lg shadow-xl p-2.5 rotate-3 group-hover:rotate-0 ${tilt}`}>
      <div className="h-[72px] rounded-md bg-ft-pink/70 flex items-center justify-center overflow-hidden">
        <span className="w-9 h-11 rounded-t-full rounded-b-md bg-white/80 transition-transform duration-500 group-hover:scale-110" />
      </div>
      <div className="mt-2">
        <Line w="80%" className="bg-gray-300" />
      </div>
      <div className="mt-2 flex items-center justify-between">
        <span className="text-[11px] font-semibold text-ft-ink">₹1,499</span>
        <span className="text-[8px] text-amber-500">★★★★★</span>
      </div>
      <span className="relative mt-2 block h-[18px] rounded-md bg-ft-ink group-hover:bg-emerald-600 transition-colors duration-300 delay-300 text-white text-[7px] uppercase tracking-wider overflow-hidden">
        <span className="absolute inset-0 flex items-center justify-center transition-all duration-300 delay-300 group-hover:-translate-y-full group-hover:opacity-0">
          Add to cart
        </span>
        <span className="absolute inset-0 flex items-center justify-center gap-1 translate-y-full opacity-0 transition-all duration-300 delay-300 group-hover:translate-y-0 group-hover:opacity-100">
          <Check className="w-2.5 h-2.5" strokeWidth={3} /> Added
        </span>
      </span>
    </div>
    <span className="absolute -top-3 -right-5 w-9 h-9 rounded-full bg-white shadow-lg flex items-center justify-center text-ft-ink">
      <ShoppingCart className="w-4 h-4" strokeWidth={2} />
      <span
        className="svc-bump absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-rose-500 text-white text-[7px] font-semibold overflow-hidden"
        style={d(650)}
      >
        <span className="absolute inset-0 flex items-center justify-center transition-transform duration-200 delay-[650ms] group-hover:-translate-y-full">
          2
        </span>
        <span className="absolute inset-0 flex items-center justify-center translate-y-full transition-transform duration-200 delay-[650ms] group-hover:translate-y-0">
          3
        </span>
      </span>
    </span>
  </div>
);

/** A phone screen whose feed scrolls while hovered. */
const PhoneScreen = ({ accent }: { accent: string }) => (
  <div className="relative h-full flex flex-col">
    <div className="flex-1 overflow-hidden">
      <div className="svc-scroll flex flex-col gap-1.5">
        <Line w="55%" className="bg-ft-ink h-1.5" />
        <span className={`h-10 shrink-0 rounded-md ${accent}`} />
        <div className="grid grid-cols-2 gap-1">
          <span className="h-7 rounded bg-gray-100" />
          <span className="h-7 rounded bg-gray-100" />
        </div>
        <Line w="80%" />
        <Line w="60%" />
        <span className="h-10 shrink-0 rounded-md bg-ft-yellow" />
        <Line w="70%" />
        <div className="grid grid-cols-2 gap-1">
          <span className="h-7 rounded bg-ft-sky" />
          <span className="h-7 rounded bg-gray-100" />
        </div>
        <Line w="50%" />
      </div>
    </div>
    <div className="flex justify-around pt-1 mt-1 border-t border-gray-100">
      <span className="w-1.5 h-1.5 rounded-full bg-ft-ink" />
      <span className="w-1.5 h-1.5 rounded-full bg-gray-300" />
      <span className="w-1.5 h-1.5 rounded-full bg-gray-300" />
    </div>
  </div>
);

/** Two phones; both feeds scroll on hover. */
const MobileArt = () => (
  <div className="relative w-[150px] h-[150px]">
    <div
      className={`absolute left-0 top-3 w-[76px] h-[140px] bg-white rounded-[14px] border-[3px] border-ft-ink/80 p-1.5 shadow-lg -rotate-12 group-hover:-rotate-6 ${tilt}`}
    >
      <PhoneScreen accent="bg-ft-lime" />
    </div>
    <div
      className={`absolute right-2 top-0 w-[80px] h-[148px] bg-white rounded-[15px] border-[3px] border-ft-ink p-1.5 shadow-xl rotate-6 group-hover:rotate-0 group-hover:-translate-y-1 ${tilt}`}
    >
      <span className="block mx-auto mb-1.5 w-6 h-1 rounded-full bg-ft-ink" />
      <div className="h-[calc(100%-10px)]">
        <PhoneScreen accent="bg-ft-lavender" />
      </div>
    </div>
  </div>
);

/** Artboard: the cursor drags the selected shape wider and picks a new colour. */
const DesignArt = () => (
  <div className={`relative w-[190px] bg-white rounded-lg shadow-xl p-3 -rotate-2 group-hover:rotate-0 ${tilt}`}>
    <div className="flex items-center justify-between mb-2">
      <span className="text-[7px] uppercase tracking-wider text-gray-400">Frame 01</span>
      <span className="text-[7px] text-gray-400 tabular-nums">
        <span className="group-hover:hidden">56 × 40</span>
        <span className="hidden group-hover:inline text-blue-500">76 × 40</span>
      </span>
    </div>
    <div className="relative h-[92px] rounded-md bg-gray-50 flex items-center justify-center gap-3">
      <span className="w-12 h-12 rounded-full bg-ft-yellow transition-transform duration-500 group-hover:-translate-x-1" />
      <span className="relative w-14 group-hover:w-[76px] h-10 rounded-md bg-ft-sky group-hover:bg-ft-pink transition-all duration-700 delay-150 ease-out">
        <span className="absolute -inset-1.5 border border-dashed border-blue-500" />
        {['-top-2.5 -left-2.5', '-top-2.5 -right-2.5', '-bottom-2.5 -left-2.5', '-bottom-2.5 -right-2.5'].map((pos) => (
          <span key={pos} className={`absolute ${pos} w-1.5 h-1.5 bg-white border border-blue-500`} />
        ))}
      </span>
      <MousePointer2
        className="absolute bottom-2 right-6 w-4 h-4 text-ft-ink fill-white transition-transform duration-700 delay-150 ease-out group-hover:translate-x-2 group-hover:-translate-y-1"
        strokeWidth={2}
      />
    </div>
    <div className="mt-2 flex gap-1.5">
      {['bg-ft-ink', 'bg-ft-lavender', 'bg-ft-lime', 'bg-ft-pink', 'bg-ft-yellow'].map((c) => (
        <span
          key={c}
          className={`w-4 h-4 rounded-full ${c} border border-black/5 transition-shadow duration-300 delay-150 ${
            c === 'bg-ft-pink' ? 'group-hover:ring-2 group-hover:ring-blue-500 group-hover:ring-offset-1' : ''
          }`}
        />
      ))}
    </div>
  </div>
);

/** Admin table: rows load in, and the pending order gets paid. */
const CustomSoftwareArt = () => (
  <div className={`w-[200px] bg-white rounded-lg shadow-xl overflow-hidden rotate-2 group-hover:rotate-0 ${tilt}`}>
    <div className="flex items-center justify-between px-3 py-2 bg-ft-ink text-white">
      <span className="text-[7px] uppercase tracking-wider">Orders</span>
      <span className="text-[7px] text-white/60 flex items-center gap-1">
        <span className="w-1.5 h-1.5 rounded-full border border-white/60 border-t-transparent svc-spin" />
        Live
      </span>
    </div>
    {[
      ['#1042', 'Paid', 'bg-emerald-100 text-emerald-700'],
      ['#1041', 'Pending', 'bg-amber-100 text-amber-700'],
      ['#1040', 'Paid', 'bg-emerald-100 text-emerald-700'],
      ['#1039', 'Shipped', 'bg-sky-100 text-sky-700'],
    ].map(([id, status, pill], i) => (
      <div
        key={id}
        className={`svc-pop flex items-center gap-2 px-3 py-1.5 border-b border-gray-100 last:border-0 ${
          status === 'Pending' ? 'transition-colors duration-500 delay-[900ms] group-hover:bg-emerald-50' : ''
        }`}
        style={d(i * 110)}
      >
        <span className="text-[8px] font-mono text-gray-500 w-8">{id}</span>
        <span className="flex-1">
          <Line w="70%" />
        </span>
        {status === 'Pending' ? (
          <span className="relative h-[13px] w-[34px] rounded-full overflow-hidden text-[6px] font-semibold uppercase">
            <span className="absolute inset-0 flex items-center justify-center bg-amber-100 text-amber-700 transition-opacity duration-300 delay-[900ms] group-hover:opacity-0">
              Pending
            </span>
            <span className="absolute inset-0 flex items-center justify-center bg-emerald-100 text-emerald-700 opacity-0 transition-opacity duration-300 delay-[900ms] group-hover:opacity-100">
              Paid
            </span>
          </span>
        ) : (
          <span className={`px-1.5 py-0.5 rounded-full text-[6px] font-semibold uppercase ${pill}`}>{status}</span>
        )}
      </div>
    ))}
  </div>
);

/** Chat: the question is sent, the bot types its reply, then keeps typing. */
const AiArt = () => (
  <div className={`relative w-[190px] flex flex-col gap-2 -rotate-2 group-hover:rotate-0 ${tilt}`}>
    <span className="svc-pop self-end max-w-[75%] px-3 py-2 rounded-2xl rounded-br-sm bg-ft-ink text-white text-[8px] leading-snug shadow-lg">
      Where is my order?
    </span>
    <div className="self-start flex items-end gap-1.5">
      <span className="svc-pop w-6 h-6 shrink-0 rounded-full bg-white shadow flex items-center justify-center text-ft-ink" style={d(350)}>
        <Sparkles className="svc-spin w-3 h-3" strokeWidth={2} />
      </span>
      <span className="svc-pop px-3 py-2 rounded-2xl rounded-bl-sm bg-white text-ft-ink text-[8px] leading-snug shadow-lg" style={d(500)}>
        <span className="svc-type inline-block" style={d(650)}>
          It ships today and arrives Friday 📦
        </span>
      </span>
    </div>
    <div className="svc-pop self-start ml-7 flex gap-1 px-3 py-2 rounded-2xl bg-white/80 shadow" style={d(1200)}>
      {[0, 150, 300].map((ms) => (
        <span key={ms} className="w-1.5 h-1.5 rounded-full bg-gray-400 animate-bounce" style={{ animationDelay: `${ms}ms` }} />
      ))}
    </div>
  </div>
);

/** Terminal: the request runs line by line, the database lights up. */
const BackendArt = () => (
  <div className="relative">
    <div className={`w-[190px] bg-ft-ink rounded-lg shadow-xl overflow-hidden rotate-2 group-hover:rotate-0 ${tilt}`}>
      <div className="flex items-center gap-2 px-2.5 py-2 border-b border-white/10">
        <Dots />
        <span className="text-[6px] uppercase tracking-wider text-white/40">api</span>
      </div>
      <div className="px-3 py-2.5 font-mono text-[8px] leading-[1.7] text-white/80">
        <div className="svc-type">
          <span className="text-emerald-400">GET</span> /api/orders
        </div>
        <div className="svc-type" style={d(500)}>
          <span className="text-white/40">→</span> <span className="text-emerald-400">200 OK</span> · 38ms
        </div>
        <div className="svc-type" style={d(950)}>
          {'{ '}
          <span className="text-sky-300">&quot;total&quot;</span>: <span className="text-amber-300">128</span>
          {' }'}
          <span className="svc-caret inline-block w-1 h-2.5 ml-0.5 -mb-0.5 bg-white/80" style={d(1400)} />
        </div>
      </div>
    </div>
    <div className="absolute -bottom-4 -right-4 flex flex-col items-center transition-transform duration-500 group-hover:-translate-y-1">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="w-10 h-3.5 -mt-1 first:mt-0 rounded-[50%] bg-white border border-ft-ink/20 shadow transition-colors duration-300 group-hover:bg-emerald-100 group-hover:border-emerald-400"
          style={{ transitionDelay: `${500 + i * 120}ms` }}
        />
      ))}
    </div>
  </div>
);

/** Chart: bars grow in turn, the growth label pops, the speed ring fills to 98. */
const GrowthArt = () => (
  <div className="relative">
    <div className={`w-[180px] bg-white rounded-lg shadow-xl p-3 -rotate-2 group-hover:rotate-0 ${tilt}`}>
      <div className="flex items-center gap-2 pr-8">
        <span className="text-[7px] uppercase tracking-wider text-gray-400">Visitors</span>
        <span className="svc-pop px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[7px] font-semibold" style={d(900)}>
          +128%
        </span>
      </div>
      <div className="mt-3 h-[70px] flex items-end gap-1.5">
        {[28, 36, 32, 48, 56, 70, 88].map((h, i) => (
          <span
            key={i}
            className={`svc-rise flex-1 rounded-t-sm ${i === 6 ? 'bg-ft-ink' : 'bg-ft-sky'}`}
            style={{ height: `${h}%`, ...d(i * 90) }}
          />
        ))}
      </div>
    </div>
    <span className="absolute -top-5 -right-5 w-12 h-12 rounded-full bg-white shadow-lg flex flex-col items-center justify-center">
      <svg viewBox="0 0 40 40" className="absolute inset-0 -rotate-90">
        <circle cx="20" cy="20" r="18" fill="none" stroke="#d1fae5" strokeWidth="3" />
        <circle
          cx="20"
          cy="20"
          r="18"
          fill="none"
          stroke="#10b981"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray="113"
          strokeDashoffset="2.3"
          className="svc-ring"
        />
      </svg>
      <span className="relative text-[12px] font-semibold leading-none text-ft-ink">98</span>
      <span className="relative text-[5px] uppercase tracking-wider text-gray-400">speed</span>
    </span>
  </div>
);

/** Checklist: each task gets ticked off, then the uptime bar fills in. */
const SupportArt = () => (
  <div className={`w-[180px] bg-white rounded-lg shadow-xl p-3 rotate-2 group-hover:rotate-0 ${tilt}`}>
    <div className="flex items-center justify-between mb-2.5">
      <span className="text-[7px] uppercase tracking-wider text-gray-400">This month</span>
      <span className="flex items-center gap-1 text-[7px] text-emerald-600">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
        All good
      </span>
    </div>
    {['Backups', 'Security updates', 'Bug fixes', 'Speed check'].map((task, i) => (
      <div key={task} className="flex items-center gap-2 py-1">
        <span className="relative w-3.5 h-3.5 rounded border border-gray-300">
          <span className="svc-tick absolute -inset-px rounded bg-ft-ink text-white flex items-center justify-center" style={d(i * 220)}>
            <Check className="w-2.5 h-2.5" strokeWidth={3} />
          </span>
        </span>
        <span className="text-[8px] text-ft-ink">{task}</span>
      </div>
    ))}
    <div className="mt-2 flex items-center gap-2">
      <span className="flex-1 flex gap-[2px]">
        {Array.from({ length: 20 }, (_, i) => (
          <span
            key={i}
            className={`svc-pop flex-1 h-3 rounded-[1px] ${i === 13 ? 'bg-amber-400' : 'bg-emerald-400'}`}
            style={d(900 + i * 25)}
          />
        ))}
      </span>
      <span className="text-[7px] font-semibold text-ft-ink">99.9%</span>
    </div>
  </div>
);

const ART: Record<string, () => React.JSX.Element> = {
  web: WebArt,
  ecommerce: EcommerceArt,
  mobile: MobileArt,
  design: DesignArt,
  'custom-software': CustomSoftwareArt,
  ai: AiArt,
  backend: BackendArt,
  growth: GrowthArt,
  support: SupportArt,
};

/** The illustration for a service id (from src/data/services.ts). */
export const ServiceArt = ({ id }: { id: string }) => {
  const Art = ART[id];
  return Art ? (
    <div aria-hidden="true" className="pointer-events-none select-none">
      <Art />
    </div>
  ) : null;
};
