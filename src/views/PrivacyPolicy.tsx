'use client';

import { A, LEGAL_EMAIL, LegalPage, P, Points, type LegalSection } from '@/components/legal/LegalPage';
import { PRIVACY_LINE } from '@/components/legal/drawings';

/* /privacy-policy. Keep it true to the code: when a tool starts sending data anywhere, say so here. */

const SECTIONS: LegalSection[] = [
  {
    id: 'on-your-device',
    title: 'What stays on your device',
    body: (
      <>
        <P>
          Most FreeTool tools do their work <strong>inside your browser</strong>. When you compress an image, merge PDFs, format JSON or remove a
          background, the file is opened and changed by code running on your own device. It is not uploaded to us or to anyone else.
        </P>
        <P>
          Some tools download what they need the first time you use them, such as the AI model the background remover runs. That is a download to
          your device: your files are not sent the other way.
        </P>
      </>
    ),
  },
  {
    id: 'leaves-your-device',
    title: 'When something leaves your device',
    body: (
      <>
        <P>A few tools only work by sending something to a server. These are the ones:</P>
        <Points
          items={[
            <>
              <strong>Temporary File Share</strong> uploads the file you choose so it can give you a link. The file and the link expire after 48
              hours.
            </>,
            <>
              <strong>TinyURL Generator</strong> sends the link you enter to TinyURL, which makes the short link.
            </>,
            <>
              <strong>NoteSpace</strong> sends the text you ask its AI about to an AI service (Pollinations) to write the reply. The rest of your
              notes stay on your device.
            </>,
            <>
              <strong>Tech News</strong> loads public headlines from news sites. It does not send anything about you.
            </>,
          ]}
        />
        <P>If you would rather something private never left your device, don&rsquo;t put it into these tools.</P>
      </>
    ),
  },
  {
    id: 'what-we-collect',
    title: 'What we collect',
    body: (
      <Points
        items={[
          <>
            <strong>Messages you send us.</strong> The contact form keeps your name, email address and message so we can reply. The newsletter keeps
            your email address so we can send updates. Both are stored in our database, hosted by Supabase.
          </>,
          <>
            <strong>Tool counts.</strong> We count views and upvotes for each tool to show which are popular. Each count carries a random ID that your
            browser makes and keeps. It is not your name and is not linked to an account.
          </>,
          <>
            <strong>Analytics, if you accept cookies.</strong> Google Analytics tells us which pages are visited, from what kind of device and roughly
            where. It loads only after you accept cookies.
          </>,
          <>
            <strong>Ads, if you accept cookies.</strong> Google AdSense shows the ads that keep FreeTool free. Google may use cookies to choose them,
            including ads based on your interests. You can turn that off in <A href="https://adssettings.google.com/">Google&rsquo;s ad settings</A>.
          </>,
        ]}
      />
    ),
  },
  {
    id: 'what-we-dont',
    title: 'What we don’t do',
    body: (
      <Points
        items={[
          'We don’t sell your data, or give it away.',
          'We don’t look at the files you open in our tools.',
          'We don’t ask you to sign up or tell us who you are to use a tool.',
          'We don’t collect anything about you beyond what this page lists.',
        ]}
      />
    ),
  },
  {
    id: 'in-your-browser',
    title: 'What your browser keeps',
    body: (
      <P>
        To be useful next time, the site keeps a few things in your browser&rsquo;s own storage: the tools you used or pinned, light or dark mode,
        and work you save in tools such as the code editors and NoteSpace. It stays on your device, and clearing this site&rsquo;s data in your
        browser removes it. The <A href="/cookie-policy/">cookie policy</A> lists every item.
      </P>
    ),
  },
  {
    id: 'security',
    title: 'Keeping it safe',
    body: (
      <P>
        The site is only served over an encrypted connection (HTTPS), and access to the little we store is limited to the people who run FreeTool. No
        service on the internet can promise to be perfectly secure, which is one more reason most tools never send your files anywhere.
      </P>
    ),
  },
  {
    id: 'your-rights',
    title: 'Your choices and rights',
    body: (
      <>
        <P>
          You can accept or decline cookies, and change your answer at any time on the <A href="/cookie-policy/#your-choice">cookie policy</A>.
        </P>
        <P>
          You can ask us what we hold about you, and to correct or delete it, by writing to <A href={`mailto:${LEGAL_EMAIL}`}>{LEGAL_EMAIL}</A>.
          Depending on where you live (under the GDPR in Europe, for example), the law may give you more rights. We aim to answer within 30 days.
        </P>
      </>
    ),
  },
  {
    id: 'children',
    title: 'Children',
    body: <P>FreeTool is not made for children under 13, and we don&rsquo;t knowingly collect information from them.</P>,
  },
  {
    id: 'changes',
    title: 'Changes to this policy',
    body: (
      <P>
        When this policy changes, the date at the top of the page changes with it. If a change matters, such as a tool starting to send data
        somewhere, we will say so on the site as well.
      </P>
    ),
  },
];

export const PrivacyPolicy = () => (
  <LegalPage
    page="privacy"
    title={
      <>
        Your files stay
        <br />
        with you.
      </>
    }
    lead="FreeTool is a set of free tools that mostly run inside your browser. This page explains what that means for your data, the few times something leaves your device, and what you can do about it."
    updated="28 December 2026"
    line={PRIVACY_LINE}
    summary={[
      { title: 'Files stay put.', line: 'Most tools work in your browser, so your files are never uploaded.' },
      { title: 'No account.', line: 'You never have to tell us who you are to use a tool.' },
      { title: 'Tracking, only with a yes.', line: 'Analytics and ads load only after you accept cookies.' },
    ]}
    sections={SECTIONS}
  />
);
