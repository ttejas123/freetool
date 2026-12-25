'use client';

import { useEffect, useState } from 'react';
import { ArrowUpRight, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { toast } from '@/store/toastStore';

/*
 * /contact: a quiet, editorial page. One large statement with the email as the main link,
 * the other ways to reach us as a short action list, and a form with underline fields. Almost no colour —
 * ink on white (white on near-black in dark mode). Submissions go to Supabase
 * (contact_submissions). Arriving from a service link (/contact?service=E-commerce) pre-fills
 * the message and picks "Business Inquiry".
 */

const REASONS = ['Business Inquiry', 'Feature Request', 'Report a Bug', 'Technical Support', 'Other'];
const EMPTY = { firstName: '', lastName: '', email: '', phoneNumber: '', message: '', services: [] as string[] };

const EMAIL = 'tthakare73@gmail.com';
const PHONE = '+91 8433841610';
const PHONE_HREF = 'tel:+918433841610';
const ADDRESS = 'Shiv-shakti so, A-35, 0/4, Sector-15, near Aayappa Mandir, Navi Mumbai, Maharashtra 400708, India';
const MAPS_HREF = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ADDRESS)}`;

const ink = 'text-gray-900 dark:text-white';
const muted = 'text-gray-500 dark:text-gray-400';
const hairline = 'border-gray-200 dark:border-white/10';

/** Underline field: large type, a hairline that turns ink on focus. */
const field = `w-full bg-transparent border-0 border-b ${hairline} rounded-none px-0 py-3 text-xl md:text-2xl font-light tracking-[-0.02em] ${ink} placeholder:text-gray-300 dark:placeholder:text-gray-600 outline-none focus:border-gray-900 dark:focus:border-white transition-colors`;

/** One prompt of the form: a small label beside the field. */
const Step = ({ title, htmlFor, children }: { title: string; htmlFor?: string; children: React.ReactNode }) => (
  <div className={`grid md:grid-cols-[120px_minmax(0,1fr)] gap-3 md:gap-8 py-8 border-t ${hairline}`}>
    <label htmlFor={htmlFor} className={`text-sm ${muted} md:pt-4`}>
      {title}
    </label>
    <div>{children}</div>
  </div>
);

/** One thing to do: large light title, optional note, and an arrow that turns on hover. */
const Action = ({ href, title, note, external }: { href: string; title: string; note?: string; external?: boolean }) => (
  <a
    href={href}
    {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    className={`group flex items-start justify-between gap-6 py-6 border-t ${hairline}`}
  >
    <span>
      <span className={`block text-2xl md:text-[28px] font-light tracking-[-0.03em] leading-tight ${ink}`}>{title}</span>
      {note && <span className={`block mt-1.5 text-[15px] ${muted}`}>{note}</span>}
    </span>
    <ArrowUpRight
      className={`w-6 h-6 mt-1 shrink-0 ${ink} transition-transform duration-500 group-hover:rotate-45`}
      aria-hidden="true"
    />
  </a>
);

const lineLink =
  'bg-[linear-gradient(currentColor,currentColor)] bg-no-repeat bg-[length:0%_1px] bg-[position:0_100%] hover:bg-[length:100%_1px] transition-[background-size] duration-500';

export const Contact = () => {
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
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
    <div className="pt-28 md:pt-40 pb-28 md:pb-40">
      <div className="container mx-auto px-6">
        {/* Statement */}
        <section className="max-w-5xl">
          {/* <Eyebrow className={muted}>Contact</Eyebrow> */}
          <h1
            className={`mt-6 text-[clamp(3rem,8vw,7.5rem)] font-light tracking-[-0.055em] leading-[0.92] ${ink}`}
          >
            Let&rsquo;s make
            <br />
            something good.
          </h1>
          <p className={`mt-10 text-lg ${muted}`}>Write to us directly</p>
          <a
            href={`mailto:${EMAIL}`}
            className={`group mt-2 inline-flex items-center gap-3 text-2xl md:text-4xl font-light tracking-[-0.03em] ${ink}`}
          >
            <span className={lineLink}>{EMAIL}</span>
            <ArrowUpRight className="w-6 h-6 md:w-8 md:h-8 shrink-0 transition-transform duration-500 group-hover:rotate-45" aria-hidden="true" />
          </a>
        </section>

        <div className="mt-24 md:mt-36 grid lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] gap-16 lg:gap-24">
          {/* Other ways to reach us */}
          <aside aria-label="Other ways to reach us" className="order-last lg:order-first">
            <Action href={`mailto:${EMAIL}`} title="Write an email" note={EMAIL} />
            <Action href={PHONE_HREF} title="Call for urgent issues" note={`${PHONE} `} />
            <Action href={MAPS_HREF} title="Visit the studio" note="Sector-15, Navi Mumbai" external />
            <ul className={`flex items-center gap-2 pt-6 border-t ${hairline} text-[13px] font-medium ${ink}`}>
              {[
                { label: 'X', name: 'X (Twitter)', href: 'https://twitter.com/tejasthakare73' },
                { label: 'GH', name: 'GitHub', href: 'https://github.com/ttejas123' },
                { label: 'IN', name: 'LinkedIn', href: 'https://www.linkedin.com/in/tejas-thakare-041281152/' },
              ].map((x, i) => (
                <li key={x.label} className="flex items-center gap-2">
                  {i > 0 && <span aria-hidden="true" className={muted}>/</span>}
                  <a href={x.href} target="_blank" rel="noopener noreferrer" aria-label={x.name} className="hover:text-ft-purple transition-colors">
                    {x.label}
                  </a>
                </li>
              ))}
            </ul>
          </aside>

          {/* Form */}
          <section aria-labelledby="contact-form-title">
            {sent ? (
              <div role="status" className={`py-8 border-t ${hairline}`}>
                <h2 id="contact-form-title" className={`text-[clamp(2.75rem,6vw,5.5rem)] font-light tracking-[-0.05em] leading-[0.95] ${ink}`}>
                  Thank you.
                </h2>
                <p className={`mt-6 max-w-md text-lg ${muted}`}>
                  Your message is with us. We read every one and will reply to your email soon.
                </p>
                <button
                  type="button"
                  onClick={() => setSent(false)}
                  className={`mt-10 text-[15px] ${ink} ${lineLink} bg-[length:100%_1px] hover:bg-[length:0%_1px]`}
                >
                  Write another message
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit}>
                <h2 id="contact-form-title" className="sr-only">
                  Send us a message
                </h2>

                <Step title="Name" htmlFor="firstName">
                  <div className="grid sm:grid-cols-2 gap-x-8">
                    <input id="firstName" required autoComplete="given-name" placeholder="First name" aria-label="First name" value={form.firstName} onChange={set('firstName')} className={field} />
                    <input id="lastName" required autoComplete="family-name" placeholder="Last name" aria-label="Last name" value={form.lastName} onChange={set('lastName')} className={field} />
                  </div>
                </Step>

                <Step title="Contact" htmlFor="email">
                  <div className="grid sm:grid-cols-2 gap-x-8">
                    <input id="email" type="email" required autoComplete="email" placeholder="Email" aria-label="Email" value={form.email} onChange={set('email')} className={field} />
                    <input id="phone" type="tel" autoComplete="tel" placeholder="Phone (optional)" aria-label="Phone (optional)" value={form.phoneNumber} onChange={set('phoneNumber')} className={field} />
                  </div>
                </Step>

                <Step title="About">
                  <div role="group" aria-label="What is it about?" className="flex flex-wrap gap-x-6 gap-y-3 md:pt-4">
                    {REASONS.map((r) => {
                      const on = form.services.includes(r);
                      return (
                        <button
                          key={r}
                          type="button"
                          aria-pressed={on}
                          onClick={() => toggleReason(r)}
                          className={`inline-flex items-center gap-2 text-[17px] transition-colors ${on ? ink : `${muted} hover:text-gray-900 dark:hover:text-white`}`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full border transition-colors ${on ? 'bg-current border-current' : 'border-current'}`}
                            aria-hidden="true"
                          />
                          {r}
                        </button>
                      );
                    })}
                  </div>
                </Step>

                <Step title="Message" htmlFor="message">
                  <textarea
                    id="message"
                    required
                    rows={4}
                    placeholder="Tell us what you have in mind"
                    value={form.message}
                    onChange={set('message')}
                    className={`${field} resize-none leading-snug`}
                  />
                </Step>

                <div className={`flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-8 pt-10 border-t ${hairline}`}>
                  <p className={`text-[13px] ${muted} max-w-xs`}>
                    We only use your details to reply.{' '}
                    <a href="/privacy-policy" className="underline underline-offset-2 hover:text-gray-900 dark:hover:text-white">
                      Privacy policy
                    </a>
                  </p>
                  <button type="submit" disabled={loading} className={`group inline-flex items-center gap-5 self-end ${ink} disabled:opacity-60 disabled:cursor-not-allowed`}>
                    <span className="text-xl md:text-2xl font-light tracking-[-0.02em]">{loading ? 'Sending' : 'Send message'}</span>
                    <span
                      className="w-14 h-14 md:w-16 md:h-16 rounded-full bg-ft-ink text-white dark:bg-white dark:text-ft-ink flex items-center justify-center transition-transform duration-500 group-hover:rotate-45 group-disabled:rotate-0"
                      aria-hidden="true"
                    >
                      {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <ArrowUpRight className="w-5 h-5" />}
                    </span>
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
