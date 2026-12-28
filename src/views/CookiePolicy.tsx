'use client';

import { useEffect, useState } from 'react';
import { A, LegalPage, P, Rows, hairline, ink, muted, type LegalSection } from '@/components/legal/LegalPage';
import { COOKIE_LINE } from '@/components/legal/drawings';

/*
 * /cookie-policy. The lists below follow the code: the banner (CookieConsent) stores `cookie_consent`
 * and only then loads Google Analytics and AdSense (lib/analytics). Add a row when a new key is stored.
 */

const CONSENT_KEY = 'cookie_consent';

/** The visitor's current answer to the banner, and a way to be asked again. */
const ConsentChoice = () => {
  const [choice, setChoice] = useState<'granted' | 'declined' | null | undefined>(undefined);
  useEffect(() => {
    const v = localStorage.getItem(CONSENT_KEY);
    setChoice(v === 'granted' || v === 'declined' ? v : null);
  }, []);

  const askAgain = () => {
    localStorage.removeItem(CONSENT_KEY);
    window.location.reload(); // the banner shows again on a fresh load
  };

  const said = choice === 'granted' ? 'accepted' : choice === 'declined' ? 'declined' : 'not answered yet';
  return (
    <div className={`py-6 border-y ${hairline} flex flex-col sm:flex-row sm:items-center justify-between gap-5`}>
      <p className={`text-lg md:text-xl font-light ${muted}`} aria-live="polite">
        On this browser you have <span className={ink}>{choice === undefined ? '…' : said}</span>.
      </p>
      <button
        type="button"
        onClick={askAgain}
        className="self-start sm:self-auto rounded-full bg-ft-ink text-white dark:bg-white dark:text-ft-ink px-6 py-3 text-base font-light tracking-[-0.01em] hover:opacity-80 transition-opacity"
      >
        Change my choice
      </button>
    </div>
  );
};

const SECTIONS: LegalSection[] = [
  {
    id: 'what-cookies-are',
    title: 'What cookies are',
    body: (
      <P>
        Cookies are small files a website keeps in your browser. Browsers also have other storage that does the same job for web apps. This page
        covers both, because what matters is what is kept and who reads it, not what it&rsquo;s called.
      </P>
    ),
  },
  {
    id: 'your-choice',
    title: 'Your choice',
    body: (
      <>
        <P>
          The first time you visit, a banner asks whether you accept cookies. <strong>Accept</strong> loads Google Analytics and Google AdSense.{' '}
          <strong>Decline</strong> loads neither, and every tool works just the same.
        </P>
        <ConsentChoice />
        <P>
          Declining after you have accepted stops those services from loading again, but cookies they already set stay in your browser until they
          expire or you clear them.
        </P>
      </>
    ),
  },
  {
    id: 'from-google',
    title: 'Cookies from Google, only after you accept',
    body: (
      <>
        <Rows
          rows={[
            {
              name: '_ga, _ga_*',
              what: 'Google Analytics. Tells one visit from another so we can count pages and visitors.',
              note: 'Kept for up to 2 years.',
            },
            {
              name: '__gads, __gpi, IDE and others',
              what: 'Google AdSense. Shows and measures ads, stops the same ad repeating, and may choose ads based on your interests.',
              note: 'Google decides which it sets; most are kept for up to 13 months.',
            },
          ]}
        />
        <P>
          Google explains how it uses these in <A href="https://policies.google.com/technologies/cookies">how Google uses cookies</A>. You can turn
          off ads based on your interests in <A href="https://adssettings.google.com/">Google&rsquo;s ad settings</A>.
        </P>
      </>
    ),
  },
  {
    id: 'in-your-browser',
    title: 'What we keep in your browser',
    body: (
      <>
        <P>
          These are ours, are never cookies, and stay on your device. Only the random ID is ever sent, with tool view counts and upvotes, and with
          uploads to Temporary File Share to keep to its daily limit.
        </P>
        <Rows
          rows={[
            { name: 'cookie_consent', what: 'Your answer to the cookie banner.' },
            { name: 'dev-tools-storage', what: 'Light or dark mode, your favourite tools and the ones you used last.' },
            { name: 'recentTools, pinnedTools', what: 'The tools you used recently and the ones you pinned.' },
            {
              name: 'freetool_device_id, ft_device_id',
              what: 'A random ID made by your browser, so a view or upvote is counted once. It is not your name and is not linked to an account.',
            },
            { name: 'freetool_stats_cache', what: 'A copy of the tool view counts, so pages load faster.' },
            { name: 'tool-chain-handoff', what: 'Carries a result from one tool to the next when you send it on.' },
            {
              name: 'Saved work',
              what: 'Files in the JavaScript and SQL editors, your notes in NoteSpace, and saved comparisons and projects, kept so they are there next time.',
            },
          ]}
        />
      </>
    ),
  },
  {
    id: 'clearing',
    title: 'Clearing it yourself',
    body: (
      <P>
        Every browser can show and delete what a site has stored, usually under privacy or site settings. Deleting this site&rsquo;s data removes
        everything listed here, including saved work, so download anything you want to keep first. A private window keeps nothing after you close
        it. To stop Google Analytics on every site, Google offers a{' '}
        <A href="https://tools.google.com/dlpage/gaoptout">browser add-on</A>.
      </P>
    ),
  },
  {
    id: 'changes',
    title: 'Changes to this policy',
    body: <P>When we start or stop using a cookie, this page and the date at the top change with it.</P>,
  },
];

export const CookiePolicy = () => (
  <LegalPage
    page="cookies"
    title={
      <>
        Cookies, only
        <br />
        if you agree.
      </>
    }
    lead="FreeTool works without cookies. We load cookies from Google Analytics and Google AdSense only after you accept them, and you can change your mind at any time."
    updated="28 December 2026"
    line={COOKIE_LINE}
    summary={[
      { title: 'Off until you choose.', line: 'Nothing from Google loads until you press Accept.' },
      { title: 'Two outside services.', line: 'Google Analytics and Google AdSense. Nothing else.' },
      { title: 'The rest stays local.', line: 'Your settings and saved work are kept in your browser, not sent to us.' },
    ]}
    sections={SECTIONS}
  />
);
