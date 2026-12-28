'use client';

import { useRef, useState } from 'react';
import { toast } from '@/store/toastStore';
import { LogoIcon, LogoText } from '../ui/Logo';
import { Gap } from '../ui/Gap';
import { LEGAL_LINKS, NAV_LINKS } from '@/data/nav';

/*
 * Site footer, in the same printed style as /roadmap, /about and /contact: the newsletter signup as one
 * sentence with gaps (saved to contact_submissions, tagged as newsletter), the links, the phone number
 * and socials, then the FREETOOL name edge to edge with the bird sitting on it.
 */

const PHONE = '+91 8433841610';

const SOCIALS = [
  { label: 'X', name: 'X (Twitter)', href: 'https://twitter.com/tejasthakare73' },
  { label: 'GH', name: 'GitHub', href: 'https://github.com/ttejas123' },
  { label: 'IN', name: 'LinkedIn', href: 'https://www.linkedin.com/in/tejas-thakare-041281152/' },
];

const underlined =
  'bg-[linear-gradient(currentColor,currentColor)] bg-no-repeat bg-[position:0_100%] bg-[length:0%_1px] hover:bg-[length:100%_1px] transition-[background-size] duration-500';

const SignupForm = () => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'done'>('idle');
  const [wrong, setWrong] = useState<'name' | 'email' | null>(null);

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const field = (n: string) => e.currentTarget.elements.namedItem(n) as HTMLInputElement;
    const missing = !name.trim() ? 'name' : !field('email').validity.valid ? 'email' : null;
    if (missing) {
      setWrong(missing);
      field(missing).focus();
      return;
    }
    setState('sending');
    try {
      // loaded on submit: the client throws at import when Supabase env vars are missing,
      // and the footer is on every page
      const { supabase } = await import('@/lib/supabase');
      const { error } = await supabase.from('contact_submissions').insert([
        {
          first_name: name.trim(),
          last_name: '',
          email: email.trim(),
          phone: '',
          message: 'Newsletter signup: get new tools first',
          services: ['newsletter'],
        },
      ]);
      if (error) throw error;
      setState('done');
    } catch {
      toast.error('Could not sign you up right now. Please try again.');
      setState('idle');
    }
  };

  const sentence = 'text-[clamp(1.75rem,4.1vw,4.75rem)] font-light leading-[1.3] tracking-[-0.045em]';

  if (state === 'done')
    return (
      <p role="status" className={sentence}>
        Thank you, {name.trim()}. You&rsquo;ll hear first.
      </p>
    );

  return (
    <form noValidate onSubmit={submit} aria-label="Get new tools first">
      <p className={sentence}>
        Tell{' '}
        <Gap label="your name" name="name" required autoComplete="name" value={name} onChange={(e) => { setWrong(null); setName(e.target.value); }} wrong={wrong === 'name' && 'footer-error'} />{' '}
        at{' '}
        <Gap label="your email" name="email" type="email" required autoComplete="email" value={email} onChange={(e) => { setWrong(null); setEmail(e.target.value); }} wrong={wrong === 'email' && 'footer-error'} />{' '}
        when a new tool is ready.
      </p>
      <div className="mt-6 md:mt-7 flex flex-wrap items-center gap-x-6 gap-y-4">
        <button
          type="submit"
          disabled={state === 'sending'}
          className="rounded-full bg-ft-ink text-white dark:bg-white dark:text-ft-ink px-8 py-4 text-lg font-light tracking-[-0.02em] hover:opacity-80 transition-opacity disabled:opacity-60"
        >
          {state === 'sending' ? 'Sending' : 'Keep me posted'}
        </button>
        {wrong && (
          <p id="footer-error" role="alert" className="text-base text-rose-600 dark:text-rose-400">
            {wrong === 'name' ? 'Please add your name.' : 'Please add a correct email.'}
          </p>
        )}
      </div>
    </form>
  );
};

/*
 * The footer logo is complete at rest. With a mouse over empty footer space, the bird fades
 * out of the logo and fades in at the pointer, as the cursor. When the normal cursor comes back
 * (over a link, button or field, or leaving the footer), the pointer bird fades out and the
 * bird fades back in on the FREETOOL name. Cursor rules: .footer-bird-cursor in index.css.
 * The swap is driven by data-bird on the footer, so pointer moves never re-render React.
 */
const CURSOR_W = 72; // bird width while it is the cursor, px
const BIRD_RATIO = 58.03 / 220.61; // LogoIcon viewBox height / width

/* in/out: a quick fade + scale, so the bird seems to vanish in one place and appear in the other */
const swap = 'transition-[opacity,scale] duration-300 ease-out motion-reduce:transition-none';

/** `activeHref`: the main link the visitor is on, kept underlined and a little bolder. */
export const SiteFooter = ({ activeHref }: { activeHref?: string }) => {
  const footerRef = useRef<HTMLElement>(null);
  const cursorBirdRef = useRef<HTMLDivElement>(null);

  const move = (e: React.PointerEvent) => {
    const footer = footerRef.current;
    const bird = cursorBirdRef.current;
    if (e.pointerType !== 'mouse' || !footer || !bird) return;
    const f = footer.getBoundingClientRect();
    // position first, so when it fades in it appears right at the pointer
    bird.style.transform = `translate3d(${e.clientX - f.left - CURSOR_W / 2}px, ${e.clientY - f.top - (CURSOR_W * BIRD_RATIO) / 2}px, 0)`;
    // links, buttons and fields show their normal cursor, and the bird returns to the logo
    const native = !!(e.target as HTMLElement).closest('a, button, input, textarea, select, label');
    footer.dataset.bird = native ? 'home' : 'cursor';
  };
  const leave = () => {
    if (footerRef.current) footerRef.current.dataset.bird = 'home';
  };

  return (
  <footer
    ref={footerRef}
    data-bird="home"
    onPointerMove={move}
    onPointerLeave={leave}
    className="group/bird footer-bird-cursor relative bg-[#f0eff4] dark:bg-[#0A0A0A] text-ft-ink dark:text-white"
  >
    {/* the pointer bird: follows the mouse; visible only while it is the cursor */}
    <div
      ref={cursorBirdRef}
      aria-hidden="true"
      className="absolute left-0 top-0 z-[70] pointer-events-none will-change-transform"
      style={{ width: CURSOR_W }}
    >
      <LogoIcon
        className={`block w-full h-auto opacity-0 scale-50 group-data-[bird=cursor]/bird:opacity-100 group-data-[bird=cursor]/bird:scale-100 ${swap}`}
      />
    </div>

    <div className="mx-auto max-w-[1920px] px-4 md:px-6 pt-10 md:pt-14 pb-5 border-t border-gray-200/70 dark:border-white/5">
      <SignupForm />

      <div className="mt-12 md:mt-16 flex flex-col md:flex-row md:items-end justify-between gap-x-16 gap-y-7">
        <nav aria-label="Footer">
          <ul className="grid grid-cols-2 sm:grid-cols-[repeat(4,auto)] whitespace-nowrap gap-x-10 lg:gap-x-20 gap-y-3 text-xl md:text-2xl font-light tracking-[-0.025em]">
            {NAV_LINKS.map((l) => (
              <li key={l.href}>
                <a
                  href={l.href}
                  aria-current={l.href === activeHref ? 'page' : undefined}
                  className={`pb-0.5 ${l.href === activeHref ? 'font-medium border-b border-current' : underlined}`}
                >
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex md:flex-col items-center md:items-end justify-between gap-3">
          <a href={`tel:${PHONE.replace(/\s/g, '')}`} className={`pb-0.5 text-xl md:text-2xl font-light tracking-[-0.025em] whitespace-nowrap ${underlined}`}>
            {PHONE}
          </a>
          <ul className="flex items-center gap-2 text-[13px] font-medium">
            {SOCIALS.map((s, i) => (
              <li key={s.label} className="flex items-center gap-2">
                {i > 0 && <span aria-hidden="true">/</span>}
                <a href={s.href} target="_blank" rel="noopener noreferrer" aria-label={s.name} className="py-2 hover:text-ft-purple transition-colors">
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* The name, edge to edge. The bird sits on it, and leaves while it is the cursor. */}
      <a href="/" aria-label="FreeTool home" className="block mt-10">
        <LogoIcon
          className={`block w-[24%] h-auto ml-auto mr-[3%] mb-[1%] group-data-[bird=cursor]/bird:opacity-0 group-data-[bird=cursor]/bird:scale-75 ${swap}`}
        />
        <LogoText className="block w-full h-auto" />
      </a>

      <div className="mt-5 md:mt-6 flex items-center justify-between gap-6 text-[13px] text-gray-500 dark:text-gray-400">
        <p suppressHydrationWarning>&copy; {new Date().getFullYear()} FreeTool</p>
        <ul className="flex gap-6">
          {LEGAL_LINKS.map((l) => (
            <li key={l.href}>
              <a
                href={`${l.href}/`}
                aria-current={l.href === activeHref ? 'page' : undefined}
                className="hover:text-ft-ink dark:hover:text-white aria-[current=page]:text-ft-ink dark:aria-[current=page]:text-white aria-[current=page]:underline underline-offset-4 transition-colors"
              >
                {l.label}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  </footer>
  );
};
