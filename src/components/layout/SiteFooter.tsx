'use client';

import { useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from '@/store/toastStore';
import { LogoIcon, LogoText } from '../ui/Logo';

/*
 * Site footer: logo + socials, a "missing a tool?" pitch with the phone number, a
 * "Get new tools first" signup (saved to contact_submissions, tagged as newsletter),
 * and a bottom row of links and the copyright.
 */

const PHONE = '+91 8433841610';

/* Add Facebook / LinkedIn here once the pages exist: { label: 'FB', href: '…' }, { label: 'IN', href: '…' } */
const SOCIALS = [
  { label: 'X', name: 'X (Twitter)', href: 'https://twitter.com/tejasthakare73' },
  { label: 'GH', name: 'GitHub', href: 'https://github.com/ttejas123' },
];

const LINKS = [
  { label: 'Browse tools', href: '/tools' },
  { label: 'About us', href: '/about' },
  { label: 'Submit tool', href: '/contact' },
  { label: 'Privacy policy', href: '/privacy-policy' },
];

const field =
  'w-full bg-transparent border-0 border-b border-ft-violet dark:border-white/20 px-0 py-3 text-[15px] text-ft-ink dark:text-white placeholder:text-gray-500 focus:outline-none focus:border-ft-ink dark:focus:border-white transition-colors';

const SignupForm = () => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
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
      toast.success("You're on the list. New tools will land in your inbox first.");
      setName('');
      setEmail('');
    } catch {
      toast.error('Could not sign you up right now. Please try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label htmlFor="footer-name" className="sr-only">Name</label>
      <input id="footer-name" required autoComplete="name" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} className={field} />
      <label htmlFor="footer-email" className="sr-only">Email</label>
      <input
        id="footer-email"
        type="email"
        required
        autoComplete="email"
        placeholder="Email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className={field}
      />
      <button
        type="submit"
        disabled={sending}
        className="mt-3 h-12 rounded-xl bg-ft-ink dark:bg-white text-white dark:text-ft-ink text-sm font-semibold uppercase tracking-[0.04em] flex items-center justify-center gap-2 transition-opacity hover:opacity-90 disabled:opacity-60"
      >
        {sending && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
        Send
      </button>
    </form>
  );
};

/*
 * The footer logo is complete at rest. With a mouse over empty footer space, the bird fades
 * out of the logo and fades in at the pointer, as the cursor. When the normal cursor comes back
 * (over a link, button or field, or leaving the footer), the pointer bird fades out and the
 * bird fades back in on the FREETOOL logo. Cursor rules: .footer-bird-cursor in index.css.
 * The swap is driven by data-bird on the footer, so pointer moves never re-render React.
 */
const CURSOR_W = 72; // bird width while it is the cursor, px
const BIRD_RATIO = 58.03 / 220.61; // LogoIcon viewBox height / width

/* in/out: a quick fade + scale, so the bird seems to vanish in one place and appear in the other */
const swap = 'transition-[opacity,scale] duration-300 ease-out motion-reduce:transition-none';

export const SiteFooter = () => {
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

    <div className="px-6 md:px-9 pt-6 pb-6 border-t border-gray-200/70 dark:border-white/5 flex flex-col">
      {/* Top: logo + socials */}
      <div className="flex items-start justify-between gap-6">
        <a href="/" aria-label="FreeTool home" className="flex flex-col items-center gap-2.5">
          {/* the logo bird: hides while the bird is the cursor */}
          <LogoIcon
            className={`block w-[104px] md:w-[136px] h-auto group-data-[bird=cursor]/bird:opacity-0 group-data-[bird=cursor]/bird:scale-75 ${swap}`}
          />
          <LogoText className="w-[100px] md:w-[128px] h-auto" />
        </a>
        <ul className="flex items-center gap-2 pt-3 text-[13px] font-medium">
          {SOCIALS.map((s, i) => (
            <li key={s.label} className="flex items-center gap-2">
              {i > 0 && <span aria-hidden="true">/</span>}
              <a href={s.href} target="_blank" rel="noopener noreferrer" aria-label={s.name} className="hover:text-ft-purple transition-colors">
                {s.label}
              </a>
            </li>
          ))}
        </ul>
      </div>

      {/* Middle: pitch + phone | signup */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-[minmax(0,500px)_1fr_minmax(0,450px)] gap-10 lg:gap-14 py-12 lg:py-14 items-center">
        <div>
          <p className="text-2xl md:text-[28px] font-medium leading-[1.2] tracking-[-0.03em]">
            Missing a tool? We build fast —{' '}
            <span className="text-gray-500 dark:text-gray-400">
              our roadmap is driven by our community. Submit a request and we’ll aim to ship it in record time.
            </span>
          </p>
          <a href={`tel:${PHONE.replace(/\s/g, '')}`} className="group mt-8 lg:mt-10 inline-block text-2xl md:text-[28px] tracking-[-0.02em]">
            {PHONE}
            <span className="block mt-3 h-px w-6 bg-ft-ink dark:bg-white transition-all duration-300 group-hover:w-full" />
          </a>
        </div>

        <div className="hidden lg:block" />

        <div>
          <h2 className="text-5xl md:text-[56px] font-medium leading-[1.02] tracking-[-0.04em]">
            Get new
            <br />
            tools first
          </h2>
          <p className="mt-4 mb-5 text-[13px] uppercase tracking-[0.02em]">New tools and updates, straight from the team.</p>
          <SignupForm />
        </div>
      </div>

      {/* Bottom: links + copyright */}
      <div className="flex flex-col-reverse md:flex-row md:items-end justify-between gap-6">
        <nav aria-label="Footer">
          <ul className="flex flex-wrap gap-x-7 gap-y-2 text-[15px] font-medium">
            {LINKS.map((l) => (
              <li key={l.href}>
                <a href={l.href} className="hover:text-ft-purple transition-colors">
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <p className="text-[13px] uppercase tracking-[0.02em] whitespace-nowrap">
          (&nbsp;&nbsp;©{new Date().getFullYear()} FreeTool. All rights reserved&nbsp;&nbsp;)
        </p>
      </div>
    </div>
  </footer>
  );
};
