'use client';

import { useState, useEffect, useRef } from 'react';
import { SEOHelmet } from '../../components/SEOHelmet';
import { Workspace } from '@/components/tools/Workspace';
import {
  SettingsCard,
  ResultCard,
  CardHead,
  Switch,
  SliderRow,
  rowTitle,
  darkPrimaryButton,
  darkSecondaryButton,
  PrivacyNote,
  OptionButton,
} from '@/components/tools/Studio';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

/*
 * Two cards side by side (stacked on phones):
 *   1. Choose your settings: password type, length, which characters, easy to read
 *   2. Copy your password: the password on a dark card, Copy / New, strength, recent ones
 * The password updates as soon as any setting changes.
 */

type Kind = 'uppercase' | 'lowercase' | 'numbers' | 'symbols';
type Options = Record<Kind, boolean>;

const SETS: Record<Kind, string> = {
  uppercase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lowercase: 'abcdefghijklmnopqrstuvwxyz',
  numbers: '0123456789',
  symbols: '!@#$%^&*()_+~`|}{[]:;?><,./-=',
};
const LOOK_ALIKE = /[Il1O0o]/g;

const KINDS: { key: Kind; name: string; sample: string }[] = [
  { key: 'uppercase', name: 'Uppercase letters', sample: 'A–Z' },
  { key: 'lowercase', name: 'Lowercase letters', sample: 'a–z' },
  { key: 'numbers', name: 'Numbers', sample: '0–9' },
  { key: 'symbols', name: 'Symbols', sample: '!@#' },
];

const ALL: Options = { uppercase: true, lowercase: true, numbers: true, symbols: true };
const DIGITS: Options = { uppercase: false, lowercase: false, numbers: true, symbols: false };
const PRESETS: { label: string; length: number; options: Options }[] = [
  { label: 'PIN', length: 4, options: DIGITS },
  { label: 'OTP code', length: 6, options: DIGITS },
  { label: 'Simple', length: 12, options: { uppercase: true, lowercase: true, numbers: true, symbols: false } },
  { label: 'Strong', length: 16, options: ALL },
  { label: 'Very strong', length: 32, options: ALL },
];
const CUSTOM = 'Custom';

const MIN = 4;
const MAX = 64;

/** Unbiased random index in [0, n). */
const randomIndex = (n: number) => {
  const limit = Math.floor(0x100000000 / n) * n;
  const buf = new Uint32Array(1);
  do window.crypto.getRandomValues(buf);
  while (buf[0] >= limit);
  return buf[0] % n;
};

/** Easy to read drops look-alikes, except in number-only codes like PINs, which need all ten digits. */
const charsFor = (kind: Kind, easyToRead: boolean, digitsOnly = false) =>
  easyToRead && !digitsOnly ? SETS[kind].replace(LOOK_ALIKE, '') : SETS[kind];
const isDigitsOnly = (o: Options) => o.numbers && !o.uppercase && !o.lowercase && !o.symbols;

const makePassword = (length: number, options: Options, easyToRead: boolean) => {
  const kinds = (Object.keys(options) as Kind[]).filter((k) => options[k]);
  if (!kinds.length) return '';
  const digits = isDigitsOnly(options);
  const pool = kinds.map((k) => charsFor(k, easyToRead, digits)).join('');
  // one of each chosen kind first, so every chosen kind is really in the password
  const chars = kinds.slice(0, length).map((k) => {
    const set = charsFor(k, easyToRead, digits);
    return set[randomIndex(set.length)];
  });
  while (chars.length < length) chars.push(pool[randomIndex(pool.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
};

/** Strength from the number of possible passwords (bits of entropy). */
const strengthOf = (length: number, options: Options, easyToRead: boolean) => {
  const size = (Object.keys(options) as Kind[])
    .filter((k) => options[k])
    .reduce((n, k) => n + charsFor(k, easyToRead, isDigitsOnly(options)).length, 0);
  const bits = size ? Math.round(length * Math.log2(size)) : 0;
  if (bits < 40) return { bits, level: 1, label: 'Weak', bar: 'bg-ft-orange', text: 'text-ft-orange' };
  if (bits < 60) return { bits, level: 2, label: 'Okay', bar: 'bg-ft-yellow', text: 'text-ft-yellow' };
  if (bits < 90) return { bits, level: 3, label: 'Strong', bar: 'bg-ft-lime', text: 'text-ft-lime' };
  return { bits, level: 4, label: 'Very strong', bar: 'bg-ft-lime', text: 'text-ft-lime' };
};

const charClass = (c: string) =>
  /[0-9]/.test(c) ? 'text-ft-lime' : /[A-Za-z]/.test(c) ? 'text-white' : 'text-ft-violet';

/* ---------- page ---------- */

export default function PasswordGenerator() {
  const [password, setPassword] = useState('');
  const [length, setLength] = useState(16);
  const [options, setOptions] = useState<Options>(ALL);
  const [easyToRead, setEasyToRead] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const resultRef = useRef<HTMLElement>(null);

  const remember = (p: string) => setRecent((r) => [p, ...r.filter((x) => x !== p)].slice(0, 5));

  const generate = (len = length, opt = options, easy = easyToRead) => {
    if (password) remember(password);
    setPassword(makePassword(len, opt, easy));
    setCopied(null);
  };

  // random value, so it is made after the page loads (not on the server)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first password is random, so it must be made in the browser
    setPassword(makePassword(16, ALL, true));
  }, []);

  const toggleKind = (k: Kind) => {
    const next = { ...options, [k]: !options[k] };
    if (!Object.values(next).some(Boolean)) return; // keep at least one
    setOptions(next);
    generate(length, next);
  };

  const pickType = (label: string) => {
    const p = PRESETS.find((x) => x.label === label);
    if (!p) return;
    setLength(p.length);
    setOptions(p.options);
    generate(p.length, p.options);
  };

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      remember(value);
      setCopied(value);
      setTimeout(() => setCopied((c) => (c === value ? null : c)), 1600);
    } catch {
      /* clipboard blocked: the password can still be selected by hand */
    }
  };

  const strength = strengthOf(length, options, easyToRead);
  const type =
    PRESETS.find(
      (p) => p.length === length && (Object.keys(p.options) as Kind[]).every((k) => p.options[k] === options[k]),
    )?.label ?? CUSTOM;
  const onlyOne = Object.values(options).filter(Boolean).length === 1;

  const settings = (
    <SettingsCard>
      <CardHead
        title="1. Choose your settings"
        subtitle="Pick a password type, then adjust the options below."
      />

      <div className="divide-y divide-gray-100 dark:divide-white/10">
        {/* type */}
        <div className="pb-5">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <p className={rowTitle}>Password type</p>
            {type === CUSTOM && <span className="text-sm text-gray-500 dark:text-gray-400">Custom</span>}
          </div>
          <div role="group" aria-label="Password type" className="grid grid-cols-3 sm:grid-cols-5 gap-2">
            {PRESETS.map((p) => (
              <OptionButton key={p.label} selected={type === p.label} onClick={() => pickType(p.label)} className="px-1 text-[13px] sm:text-sm">
                {p.label}
              </OptionButton>
            ))}
          </div>
        </div>

        {/* length */}
        <SliderRow
          id="pw-length"
          title="Password length"
          value={length}
          display={`${length} characters`}
          min={MIN}
          max={MAX}
          onChange={(v) => {
            setLength(v);
            generate(v);
          }}
          minLabel={`${MIN} characters`}
          maxLabel={`${MAX} characters`}
        />

        {/* characters */}
        <div className="py-5">
          <p className={cn(rowTitle, 'mb-2')}>Include characters</p>
          <ul className="divide-y divide-gray-100 dark:divide-white/10">
            {KINDS.map(({ key, name, sample }) => (
              <li key={key} className="flex items-center justify-between gap-4 py-3">
                <span className="text-[15px] text-gray-800 dark:text-gray-200">
                  {name}
                  <span className="ml-2.5 text-gray-400">{sample}</span>
                </span>
                <Switch
                  checked={options[key]}
                  onChange={() => toggleKind(key)}
                  label={name}
                  disabled={options[key] && onlyOne}
                />
              </li>
            ))}
          </ul>
        </div>

        {/* easy to read */}
        <div className="py-5 flex items-center justify-between gap-4">
          <span>
            <span className={cn(rowTitle, 'block')}>Easy to read</span>
            <span className="block mt-0.5 text-sm text-gray-500 dark:text-gray-400">Skip similar characters like I, l, 1 and 0</span>
          </span>
          <Switch
            checked={easyToRead}
            onChange={() => {
              setEasyToRead(!easyToRead);
              generate(length, options, !easyToRead);
            }}
            label="Easy to read"
          />
        </div>
      </div>

      <div className="mt-auto pt-5 border-t border-gray-100 dark:border-white/10">
        <button
          type="button"
          onClick={() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
          className="w-full h-12 rounded-xl bg-ft-purple text-white text-[15px] font-semibold hover:bg-brand-700 transition-colors"
        >
          View your password
        </button>
        <p className="mt-3 text-center text-sm text-gray-500 dark:text-gray-400">
          Your password updates automatically as you make changes.
        </p>
      </div>
    </SettingsCard>
  );

  const result = (
    <ResultCard ref={resultRef}>
      <CardHead
        title="2. Copy your password"
        subtitle="Ready to use. Copy it, then paste it into your account."
      />

      {/* the password */}
      <div className="rounded-[22px] bg-[#23222a] p-5 sm:p-6 md:p-7 text-white">
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 truncate text-[11px] md:text-xs font-medium uppercase tracking-[0.12em] md:tracking-[0.16em] text-white/50">
            <span className="sm:hidden">Password</span>
            <span className="hidden sm:inline">Your generated password</span>
          </p>
          <span className="shrink-0 rounded-md bg-ft-lime/15 px-2.5 py-1 text-[11px] md:text-xs font-medium uppercase tracking-wide text-ft-lime">
            Local only
          </span>
        </div>

        <p
          aria-live="polite"
          className={cn(
            'mt-6 min-h-[1.25em] font-mono break-all leading-tight select-all',
            length > 40 ? 'text-lg md:text-2xl' : length > 20 ? 'text-xl md:text-3xl' : 'text-2xl sm:text-3xl md:text-[40px]',
          )}
        >
          {password.split('').map((c, i) => (
            <span key={i} className={charClass(c)}>
              {c}
            </span>
          ))}
        </p>

        <div className="mt-7 flex gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => copy(password)}
            className={cn(darkPrimaryButton, 'flex-1')}
          >
            {copied === password && <Check className="w-4 h-4" />}
            {copied === password ? 'Copied' : 'Copy password'}
          </button>
          <button
            type="button"
            onClick={() => generate()}
            className={darkSecondaryButton}
          >
            New password
          </button>
        </div>

        <div className="mt-7 flex gap-1.5" aria-hidden="true">
          {[1, 2, 3, 4].map((n) => (
            <span
              key={n}
              className={cn('h-1 flex-1 rounded-full transition-colors', n <= strength.level ? strength.bar : 'bg-white/10')}
            />
          ))}
        </div>
        <p className="mt-3 flex items-baseline justify-between gap-3 text-sm md:text-[15px]">
          <span className={strength.text}>{strength.label}</span>
          <span className="text-white/50 tabular-nums">{strength.bits} bits of entropy</span>
        </p>
      </div>

      {/* recent */}
      <div className="mt-7">
        <p className={cn(rowTitle, 'mb-3')}>Recent passwords</p>
        {recent.length ? (
          <ul className="max-h-[172px] overflow-y-auto divide-y divide-gray-100 dark:divide-white/10 rounded-xl border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5">
            {recent.map((p) => (
              <li key={p} className="flex items-center gap-3 pl-4 pr-2 py-1.5">
                <span className="flex-1 min-w-0 truncate font-mono text-sm text-gray-700 dark:text-gray-300">{p}</span>
                <button
                  type="button"
                  onClick={() => copy(p)}
                  className={cn(
                    'shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                    copied === p
                      ? 'text-ft-purple'
                      : 'text-gray-500 hover:text-gray-900 hover:bg-ft-mist dark:hover:text-white dark:hover:bg-white/10',
                  )}
                >
                  {copied === p ? 'Copied' : 'Copy'}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="rounded-xl border border-dashed border-gray-300 dark:border-white/15 px-6 py-7 text-center text-[15px] leading-relaxed text-gray-500 dark:text-gray-400">
            Your recent passwords will appear here.
            <br />
            Only for this session. Never saved.
          </div>
        )}
      </div>

      <PrivacyNote>Your passwords stay yours. Generated on your device, never stored or sent to a server.</PrivacyNote>
    </ResultCard>
  );

  return (
    <div className="w-full">
      <SEOHelmet title="Secure Password Generator" description="Generate secure passwords with strength checker." />
      <Workspace even steps={[settings]} result={result} />
    </div>
  );
}
