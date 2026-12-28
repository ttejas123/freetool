'use client';

import { LongLine } from '@/components/about/Drawings';

/*
 * The frame of /privacy-policy, /cookie-policy and /terms, in the printed style of /about and /roadmap:
 * large light type, an ink line under the headline, thin rules, no cards and no colour.
 *   Opening         links between the three pages, the headline, one sentence, the date, the line
 *   Short version   three columns
 *   The text        numbered sections, with a list of them beside it from lg up
 *   Closing         one sentence with the address to write to
 */

export const LEGAL_EMAIL = 'tthakare73@gmail.com';

export const ink = 'text-gray-900 dark:text-white';
export const muted = 'text-gray-500 dark:text-gray-400';
export const hairline = 'border-gray-200 dark:border-white/10';
export const underlined =
  'bg-[linear-gradient(currentColor,currentColor)] bg-no-repeat bg-[position:0_100%] bg-[length:100%_1px] hover:bg-[length:0%_1px] transition-[background-size] duration-500';

const PAGES = [
  { id: 'privacy', label: 'Privacy', href: '/privacy-policy/' },
  { id: 'cookies', label: 'Cookies', href: '/cookie-policy/' },
  { id: 'terms', label: 'Terms', href: '/terms/' },
] as const;

export type LegalSection = { id: string; title: string; body: React.ReactNode };

/* ---------- pieces for the section text ---------- */

export const P = ({ children }: { children: React.ReactNode }) => (
  <p className={`text-lg md:text-xl font-light leading-[1.6] text-pretty ${muted} [&_strong]:font-normal [&_strong]:text-gray-900 dark:[&_strong]:text-white`}>
    {children}
  </p>
);

export const A = ({ href, children }: { href: string; children: React.ReactNode }) => {
  const away = href.startsWith('http');
  return (
    <a href={href} {...(away ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className={`${ink} ${underlined}`}>
      {children}
    </a>
  );
};

/** Short points, one per ruled line. */
export const Points = ({ items }: { items: React.ReactNode[] }) => (
  <ul className={`border-t ${hairline}`}>
    {items.map((item, i) => (
      <li
        key={i}
        className={`py-4 border-b ${hairline} text-lg font-light leading-[1.55] text-pretty ${muted} [&_strong]:font-normal [&_strong]:text-gray-900 dark:[&_strong]:text-white`}
      >
        {item}
      </li>
    ))}
  </ul>
);

/** A name, what it is for, and a note (such as how long it is kept), one per ruled line. */
export const Rows = ({ rows }: { rows: { name: React.ReactNode; what: React.ReactNode; note?: React.ReactNode }[] }) => (
  <dl className={`border-t ${hairline}`}>
    {rows.map((r, i) => (
      <div key={i} className={`py-4 border-b ${hairline} grid sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)] gap-x-8 gap-y-1`}>
        <dt className={`font-mono text-[13px] leading-[1.9] break-words ${ink}`}>{r.name}</dt>
        <dd className={`text-base md:text-lg font-light leading-[1.55] text-pretty ${muted}`}>
          {r.what}
          {r.note && <span className="block mt-1 text-sm text-gray-400 dark:text-gray-500">{r.note}</span>}
        </dd>
      </div>
    ))}
  </dl>
);

/* ---------- the page ---------- */

export const LegalPage = ({
  page,
  title,
  lead,
  updated,
  line,
  summary,
  sections,
}: {
  page: (typeof PAGES)[number]['id'];
  title: React.ReactNode;
  lead: React.ReactNode;
  updated: string;
  line: string;
  summary: { title: string; line: React.ReactNode }[];
  sections: LegalSection[];
}) => (
  <div className="pt-10 md:pt-16 pb-28 md:pb-44">
    <div className="mx-auto max-w-[1920px] px-4 md:px-6">
      {/* the three pages, with this one marked */}
      <nav aria-label="Policies" className="flex items-center gap-2 text-[13px] font-medium">
        {PAGES.map((p, i) => (
          <span key={p.id} className="flex items-center gap-2">
            {i > 0 && (
              <span aria-hidden="true" className={muted}>
                /
              </span>
            )}
            <a
              href={p.href}
              aria-current={p.id === page ? 'page' : undefined}
              className={`py-2 transition-colors ${p.id === page ? ink : `${muted} hover:text-gray-900 dark:hover:text-white`}`}
            >
              {p.label}
            </a>
          </span>
        ))}
      </nav>

      <h1 className={`mt-8 md:mt-12 text-[clamp(3.25rem,9.6vw,11.5rem)] font-light tracking-[-0.065em] leading-[0.88] ${ink}`}>{title}</h1>

      <div className="mt-10 md:mt-14 grid lg:grid-cols-12 gap-x-16 gap-y-6 items-end">
        <p className={`lg:col-span-8 max-w-4xl text-[clamp(1.35rem,2.1vw,2.25rem)] font-light leading-[1.3] tracking-[-0.03em] text-pretty ${muted}`}>
          {lead}
        </p>
        <p className={`lg:col-span-4 lg:text-right text-[13px] font-medium ${muted}`}>
          Last updated <time className={ink}>{updated}</time>
        </p>
      </div>
    </div>

    <LongLine d={line} className={`mt-14 md:mt-20 md:h-[clamp(200px,18.05vw,420px)] ${ink}`} />

    <div className="mx-auto max-w-[1920px] px-4 md:px-6">
      <section aria-labelledby="short-version" className="mt-20 md:mt-32">
        <h2 id="short-version" className={`text-4xl md:text-6xl font-light tracking-[-0.045em] leading-[1] ${ink}`}>
          The short version
        </h2>
        <ul className="mt-6 md:mt-14 grid md:grid-cols-3">
          {summary.map((s) => (
            <li
              key={s.title}
              className={`py-8 md:py-0 md:px-8 lg:px-12 first:md:pl-0 last:md:pr-0 border-t md:border-t-0 md:border-l first:border-t-0 first:md:border-l-0 ${hairline}`}
            >
              <h3 className={`text-3xl lg:text-[42px] font-light tracking-[-0.045em] leading-[1.02] ${ink}`}>{s.title}</h3>
              <p className={`mt-4 max-w-sm text-lg font-light leading-[1.5] text-pretty ${muted}`}>{s.line}</p>
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-24 md:mt-40 grid lg:grid-cols-12 gap-x-16">
        {/* list of sections, beside the text from lg up */}
        <aside className="hidden lg:block lg:col-span-4">
          <nav aria-label="On this page" className="sticky top-28">
            <p className={`text-[13px] font-medium ${muted}`}>On this page</p>
            <ol className="mt-5 space-y-2.5">
              {sections.map((s, i) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className={`group flex gap-4 text-lg font-light ${muted} hover:text-gray-900 dark:hover:text-white transition-colors`}>
                    <span className="w-6 shrink-0 font-mono text-[13px] leading-[1.9]">{String(i + 1).padStart(2, '0')}</span>
                    {s.title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </aside>

        <div className="lg:col-span-8">
          {sections.map((s, i) => (
            <section
              key={s.id}
              id={s.id}
              aria-labelledby={`${s.id}-title`}
              className={`scroll-mt-24 py-12 md:py-16 border-t ${hairline} first:border-t-0 first:pt-0 grid md:grid-cols-[4rem_minmax(0,1fr)] gap-x-6 gap-y-4`}
            >
              <span className={`font-mono text-[13px] leading-[2.4] ${muted}`}>{String(i + 1).padStart(2, '0')}</span>
              <div>
                <h2 id={`${s.id}-title`} className={`text-3xl md:text-[42px] font-light tracking-[-0.045em] leading-[1.05] ${ink}`}>
                  {s.title}
                </h2>
                <div className="mt-6 md:mt-8 max-w-3xl space-y-6">{s.body}</div>
              </div>
            </section>
          ))}
        </div>
      </div>

      <section className="mt-24 md:mt-44">
        <h2 className="sr-only">Questions</h2>
        <p className={`text-[clamp(1.75rem,4.1vw,4.75rem)] font-light leading-[1.18] tracking-[-0.045em] ${muted}`}>
          Something unclear? Write to{' '}
          <a href={`mailto:${LEGAL_EMAIL}`} className={`${ink} ${underlined} break-all sm:break-normal`}>
            {LEGAL_EMAIL}
          </a>{' '}
          or use the{' '}
          <a href="/contact/" className={`${ink} ${underlined}`}>
            contact page
          </a>
          .
        </p>
      </section>
    </div>
  </div>
);
