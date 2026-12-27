'use client';

import { useEffect, useState } from 'react';
import { toast } from '@/store/toastStore';
import { LongLine } from '@/components/about/Drawings';
import { Gap } from '@/components/ui/Gap';

/*
 * /contact, in the same printed style as /roadmap and /about: the headline over one unbroken line (an
 * envelope that becomes a paper plane), the form written as a letter with gaps to fill in, and the
 * other ways to reach us as one sentence. Submissions go to Supabase (contact_submissions).
 * Arriving from a service link (/contact?service=E-commerce) starts the message and picks "a project".
 */

/** `value` is what is saved; `label` is how the letter says it. */
const REASONS = [
  { value: 'Business Inquiry', label: 'a project' },
  { value: 'Feature Request', label: 'a new tool' },
  { value: 'Report a Bug', label: 'a bug' },
  { value: 'Technical Support', label: 'some help' },
  { value: 'Other', label: 'something else' },
];
const EMPTY = { firstName: '', lastName: '', email: '', phoneNumber: '', message: '', services: [] as string[] };

const EMAIL = 'tthakare73@gmail.com';
const PHONE = '+91 8433841610';
const PHONE_HREF = 'tel:+918433841610';
const ADDRESS = 'Shiv-shakti so, A-35, 0/4, Sector-15, near Aayappa Mandir, Navi Mumbai, Maharashtra 400708, India';
const MAPS_HREF = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ADDRESS)}`;

const ink = 'text-gray-900 dark:text-white';
const muted = 'text-gray-500 dark:text-gray-400';
const hairline = 'border-gray-200 dark:border-white/10';

const link =
  'bg-[linear-gradient(currentColor,currentColor)] bg-no-repeat bg-[position:0_100%] transition-[background-size] duration-500';
const underlined = `${link} bg-[length:100%_1px] hover:bg-[length:0%_1px]`;

const placeholder = 'placeholder:text-gray-400 dark:placeholder:text-gray-500';

/** What to say when a field is missing or wrong, by field name. */
const ASK: Record<string, string> = {
  firstName: 'Please add your first name.',
  lastName: 'Please add your last name.',
  message: 'Please write a few words.',
  email: 'Please add a correct email, so we can write back.',
};

/** A word to choose: circled in pen when picked. */
const Choice = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) => (
  <button
    type="button"
    aria-pressed={on}
    onClick={onClick}
    className={`relative whitespace-nowrap tracking-[inherit] leading-[1.25] transition-colors ${on ? ink : `${muted} hover:text-gray-900 dark:hover:text-white`}`}
  >
    {children}
    <svg
      viewBox="0 0 200 60"
      preserveAspectRatio="none"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      aria-hidden="true"
      className={`pointer-events-none absolute -inset-x-[0.45em] -inset-y-[0.12em] w-[calc(100%+0.9em)] h-[calc(100%+0.24em)] overflow-visible transition-[clip-path] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
        on ? '[clip-path:inset(-10px)]' : '[clip-path:inset(-10px_110%_-10px_-10px)]'
      }`}
    >
      <path vectorEffect="non-scaling-stroke" d="M34 11C78 1 190 -1 196 27C201 53 118 59 72 57C28 55 1 46 4 28C7 10 70 3 142 7" />
    </svg>
  </button>
);

export const Contact = () => {
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setWrong(null);
      setForm((f) => ({ ...f, [k]: e.target.value }));
    };

  // Arriving from a service link (e.g. /contact?service=E-commerce): pre-fill the inquiry.
  useEffect(() => {
    const service = new URLSearchParams(window.location.search).get('service');
    if (!service) return;
    setForm((f) => ({
      ...f,
      message: f.message || `Hi! I'm interested in your ${service} services.`,
      services: f.services.includes('Business Inquiry') ? f.services : [...f.services, 'Business Inquiry'],
    }));
  }, []);

  const toggleReason = (r: string) =>
    setForm((f) => ({ ...f, services: f.services.includes(r) ? f.services.filter((s) => s !== r) : [...f.services, r] }));

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // our own short message instead of the browser's bubble
    const missing = [...e.currentTarget.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')].find(
      (el) => !el.validity.valid || (el.required && !el.value.trim()),
    );
    if (missing) {
      setWrong(missing.name);
      missing.focus();
      return;
    }
    setLoading(true);
    try {
      const { supabase } = await import('@/lib/supabase');
      const { error } = await supabase.from('contact_submissions').insert([
        {
          first_name: form.firstName.trim(),
          last_name: form.lastName.trim(),
          email: form.email.trim(),
          phone: form.phoneNumber.trim(),
          message: form.message.trim(),
          services: form.services,
        },
      ]);
      if (error) throw error;
      setSent(true);
      setForm(EMPTY);
    } catch (err) {
      console.error('Submission error:', err);
      toast.error(`Couldn't send your message. Please try again, or email ${EMAIL}.`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="pt-14 md:pt-20 pb-28 md:pb-44">
      <div className="mx-auto max-w-[1920px] px-4 md:px-6">
        <h1 className={`text-[clamp(3.25rem,9.6vw,11.5rem)] font-light tracking-[-0.065em] leading-[0.88] ${ink}`}>
          Let&rsquo;s make
          <br />
          something good.
        </h1>
      </div>

      <LongLine
        className={`mt-14 md:mt-20 h-[120px] md:h-[clamp(200px,18.05vw,420px)] ${ink}`}
        d="M0 220H150V92H350V220H150V92L250 166L350 92V220H500C690 220 740 60 850 64C940 68 940 186 862 186C784 186 800 52 950 52C1080 52 1110 168 1236 126L1344 48L1180 92L1236 126L1258 180L1344 48"
      />

      <div className="mx-auto max-w-[1920px] px-4 md:px-6">
        <section aria-labelledby="contact-form-title" className="mt-24 md:mt-40">
          {sent ? (
            <div role="status" className={`border-t ${hairline} pt-10 md:pt-14`}>
              <h2 id="contact-form-title" className={`text-[clamp(2.75rem,5.4vw,6rem)] font-light tracking-[-0.055em] leading-[0.95] ${ink}`}>
                Thank you.
              </h2>
              <p className={`mt-6 max-w-md text-xl md:text-2xl font-light leading-[1.45] tracking-[-0.015em] ${muted}`}>
                Your letter is with us. We&rsquo;ll write back soon.
              </p>
              <button type="button" onClick={() => setSent(false)} className={`mt-10 pb-1 text-base md:text-lg ${ink} ${underlined}`}>
                Write another
              </button>
            </div>
          ) : (
            <form
              noValidate
              onSubmit={handleSubmit}
              className={`border-t ${hairline} pt-10 md:pt-14 grid lg:grid-cols-12 gap-x-16 gap-y-12`}
            >
              <div className="lg:col-span-4">
                <h2 id="contact-form-title" className={`text-4xl md:text-6xl font-light tracking-[-0.045em] leading-[1] ${ink}`}>
                  Write to us
                </h2>
                <p className={`mt-5 max-w-xs text-lg font-light leading-[1.5] text-pretty ${muted}`}>Fill in the gaps and circle what fits.</p>
              </div>

              <div className="lg:col-span-8">
                <div className={`space-y-8 md:space-y-10 text-[clamp(1.5rem,2.35vw,2.75rem)] font-light leading-[1.65] tracking-[-0.035em] ${ink}`}>
                  <p>
                    Hello, I&rsquo;m{' '}
                    <Gap label="First name" name="firstName" required autoComplete="given-name" value={form.firstName} onChange={set('firstName')} wrong={wrong === 'firstName' && 'contact-error'} />{' '}
                    <Gap label="Last name" name="lastName" required autoComplete="family-name" value={form.lastName} onChange={set('lastName')} wrong={wrong === 'lastName' && 'contact-error'} />.
                  </p>

                  <div role="group" aria-label="What is it about?" className="flex flex-wrap items-baseline gap-x-[1em] gap-y-3">
                    <span>I&rsquo;m writing about</span>
                    {REASONS.map((r) => (
                      <Choice key={r.value} on={form.services.includes(r.value)} onClick={() => toggleReason(r.value)}>
                        {r.label}
                      </Choice>
                    ))}
                  </div>

                  {/* ruled like writing paper (whole-pixel lines, or some rules vanish); grows with the message (the hidden copy sets the height) */}
                  <div
                    className={`grid [--line:round(1.65em,1px)] leading-[var(--line)] bg-[repeating-linear-gradient(transparent_0_calc(var(--line)-1px),var(--rule)_calc(var(--line)-1px)_var(--line))] ${
                      wrong === 'message'
                        ? '[--rule:var(--color-rose-600)]'
                        : '[--rule:var(--color-gray-300)] dark:[--rule:rgb(255_255_255/0.2)] focus-within:[--rule:var(--color-gray-500)] dark:focus-within:[--rule:rgb(255_255_255/0.45)]'
                    }`}
                  >
                    <div aria-hidden="true" className="invisible col-start-1 row-start-1 min-h-[calc(var(--line)*3)] whitespace-pre-wrap break-words">
                      {form.message + ' '}
                    </div>
                    <textarea
                      name="message"
                      required
                      rows={1}
                      placeholder="Tell us what you have in mind"
                      aria-label="Message"
                      aria-invalid={wrong === 'message' || undefined}
                      aria-describedby={wrong === 'message' ? 'contact-error' : undefined}
                      value={form.message}
                      onChange={set('message')}
                      className={`col-start-1 row-start-1 w-full h-full resize-none overflow-hidden bg-transparent p-0 tracking-[inherit] leading-[inherit] outline-none ${ink} ${placeholder}`}
                    />
                  </div>

                  <p>
                    Write back to{' '}
                    <Gap label="Your email" name="email" type="email" required autoComplete="email" value={form.email} onChange={set('email')} wrong={wrong === 'email' && 'contact-error'} />
                    {', or call '}
                    <Gap label="Phone (optional)" name="phone" type="tel" autoComplete="tel" value={form.phoneNumber} onChange={set('phoneNumber')} />.
                  </p>
                </div>

                <div className="mt-12 md:mt-16 flex flex-wrap items-center gap-x-8 gap-y-5">
                  <button
                    type="submit"
                    disabled={loading}
                    className="rounded-full bg-ft-ink text-white dark:bg-white dark:text-ft-ink px-10 py-5 text-xl font-light tracking-[-0.02em] hover:opacity-80 transition-opacity disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {loading ? 'Sending' : 'Send letter'}
                  </button>
                  {wrong ? (
                    <p id="contact-error" role="alert" className="text-base text-rose-600 dark:text-rose-400">
                      {ASK[wrong]}
                    </p>
                  ) : (
                    <p className={`text-[15px] ${muted}`}>
                      We only use your details to reply.{' '}
                      <a href="/privacy-policy/" className={`${ink} ${underlined}`}>
                        Privacy policy
                      </a>
                    </p>
                  )}
                </div>
              </div>
            </form>
          )}
        </section>

        <section aria-label="Other ways to reach us" className="mt-28 md:mt-48">
          <p className={`text-[clamp(1.75rem,4.1vw,4.75rem)] font-light leading-[1.18] tracking-[-0.045em] ${muted}`}>
            Rather talk? Email{' '}
            <a href={`mailto:${EMAIL}`} className={`break-words ${ink} ${underlined}`}>
              {EMAIL}
            </a>
            , call{' '}
            <a href={PHONE_HREF} className={`whitespace-nowrap ${ink} ${underlined}`}>
              {PHONE}
            </a>{' '}
            or visit us in{' '}
            <a href={MAPS_HREF} target="_blank" rel="noopener noreferrer" className={`${ink} ${underlined}`}>
              Navi Mumbai
            </a>
            .
          </p>
          <ul className={`mt-10 md:mt-14 flex items-center gap-2 text-[13px] font-medium ${ink}`}>
            {[
              { label: 'X', name: 'X (Twitter)', href: 'https://twitter.com/tejasthakare73' },
              { label: 'GH', name: 'GitHub', href: 'https://github.com/ttejas123' },
              { label: 'IN', name: 'LinkedIn', href: 'https://www.linkedin.com/in/tejas-thakare-041281152/' },
            ].map((x, i) => (
              <li key={x.label} className="flex items-center gap-2">
                {i > 0 && <span aria-hidden="true">/</span>}
                <a href={x.href} target="_blank" rel="noopener noreferrer" aria-label={x.name} className="py-2 hover:text-ft-purple transition-colors">
                  {x.label}
                </a>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
};
