'use client';

import { useState } from 'react';
import { toast } from '@/store/toastStore';
import { ICON_PATH, LogoIcon, LogoText } from '../ui/Logo';
import { Gap } from '../ui/Gap';
import { LEGAL_LINKS, NAV_LINKS } from '@/data/nav';
import { useFooterBird } from './useFooterBird';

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

/* Over a link the bird fades out at the pointer and in on the name. Only "swap" animates, so take-off and landing stay seamless. */
const swap =
  'group-data-[bird=swap]/bird:transition-[opacity,scale] group-data-[bird=swap]/bird:duration-300 motion-reduce:transition-none!';

/** `activeHref`: the main link the visitor is on, kept underlined and a little bolder. */
export const SiteFooter = ({ activeHref }: { activeHref?: string }) => {
  const { footerRef, skyRef, birdRef, perchRef, onPointerMove, onPointerLeave } = useFooterBird();

  return (
  <footer
    ref={footerRef}
    data-bird="home"
    onPointerMove={onPointerMove}
    onPointerLeave={onPointerLeave}
    className="group/bird footer-bird-cursor relative bg-[#f0eff4] dark:bg-[#0A0A0A] text-ft-ink dark:text-white"
  >
    {/* the flying bird (see useFooterBird). The sky is a little taller than the footer and clips, so the bird never adds scrollbars. */}
    <div ref={skyRef} aria-hidden="true" className="absolute inset-x-0 bottom-0 -top-16 z-[70] overflow-clip pointer-events-none">
      <svg
        ref={birdRef}
        viewBox="52 33 220.61 58.03"
        fill="currentColor"
        className="absolute left-0 top-0 h-auto overflow-visible"
      >
        <path
          d={ICON_PATH}
          className={`origin-center [transform-box:fill-box] group-data-[bird=home]/bird:opacity-0 group-data-[bird=swap]/bird:opacity-0 group-data-[bird=swap]/bird:scale-50 ${swap}`}
        />
      </svg>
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

      {/* The name, edge to edge. The bird sits on it, and flies off to the pointer. */}
      <a href="/" aria-label="FreeTool home" className="block mt-10">
        <span ref={perchRef} className="block w-[24%] ml-auto mr-[3%] mb-[1%]">
          <LogoIcon
            className={`block w-full h-auto group-data-[bird=cursor]/bird:opacity-0 group-data-[bird=cursor]/bird:scale-75 group-data-[bird=flying]/bird:opacity-0 group-data-[bird=flying]/bird:scale-75 ${swap}`}
          />
        </span>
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
