'use client';

import { A, LegalPage, P, Points, hairline, ink, type LegalSection } from '@/components/legal/LegalPage';
import { TERMS_LINE } from '@/components/legal/drawings';

/* /terms. */

const SECTIONS: LegalSection[] = [
  {
    id: 'agreement',
    title: 'Agreeing to these terms',
    body: (
      <P>
        By using freetool.shop (&ldquo;FreeTool&rdquo;, &ldquo;the service&rdquo;) you agree to these terms. If you don&rsquo;t agree with any
        part of them, please don&rsquo;t use the service.
      </P>
    ),
  },
  {
    id: 'service',
    title: 'The service',
    body: (
      <P>
        FreeTool is a collection of free online tools: converters, editors, generators, formatters and more. You can use them for personal or work
        tasks without an account. We may add, change or remove tools at any time, and we don&rsquo;t promise any tool will always be available.
      </P>
    ),
  },
  {
    id: 'fair-use',
    title: 'Using it fairly',
    body: (
      <>
        <P>When you use FreeTool, you agree not to:</P>
        <Points
          items={[
            'use it for anything unlawful, or to harm or deceive anyone;',
            'interfere with how the service works, or try to get around its limits, such as Temporary File Share’s upload limit;',
            'upload malware or illegal material, or shorten or share links to it;',
            'scrape the site or call it automatically at high volume without asking us first.',
          ]}
        />
      </>
    ),
  },
  {
    id: 'your-content',
    title: 'Your files and content',
    body: (
      <>
        <P>
          What you put into a tool stays yours. Most tools never send it anywhere (see the <A href="/privacy-policy/">privacy policy</A>).
        </P>
        <P>
          Where a tool does need to send or store something, such as Temporary File Share keeping a file for 48 hours and giving it to anyone with
          the link, you allow us to do only what is needed for the tool to work. You are responsible for having the right to use and share what you
          put in.
        </P>
      </>
    ),
  },
  {
    id: 'results',
    title: 'Results from tools',
    body: (
      <P>
        Tools can make mistakes, and AI features can give wrong or odd answers. Results such as calculations, conversions and health or money
        estimates are for general information, not professional advice. <strong>Check anything that matters before you rely on it</strong>, and
        keep a copy of your original files.
      </P>
    ),
  },
  {
    id: 'outside-services',
    title: 'Outside services and ads',
    body: (
      <P>
        Some tools rely on other companies, such as TinyURL for short links and an AI service for NoteSpace, and the site shows ads from Google.
        Their own terms apply to what they do. We aren&rsquo;t responsible for their services, their ads, or the sites they link to.
      </P>
    ),
  },
  {
    id: 'our-work',
    title: 'Our work',
    body: (
      <P>
        The FreeTool name, logo, design, writing and code belong to FreeTool. Open-source libraries we use stay under their own licences. Using the
        tools doesn&rsquo;t give you ownership of any of this, and you may not copy the site or present it as your own.
      </P>
    ),
  },
  {
    id: 'no-warranty',
    title: 'No warranty',
    body: (
      <>
        <P>We work hard to make the tools reliable, but they come as they are.</P>
        <p className={`p-6 border ${hairline} text-sm md:text-base font-light leading-[1.7] tracking-[0.01em] ${ink}`}>
          THE SERVICE IS PROVIDED &ldquo;AS IS&rdquo; AND &ldquo;AS AVAILABLE&rdquo;. WE DISCLAIM ALL WARRANTIES OF ANY KIND, WHETHER EXPRESS OR
          IMPLIED, INCLUDING BUT NOT LIMITED TO THE IMPLIED WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, AND NON-INFRINGEMENT.
        </p>
      </>
    ),
  },
  {
    id: 'liability',
    title: 'Limits of liability',
    body: (
      <P>
        To the fullest extent the law allows, FreeTool is not liable for any indirect, incidental, special, consequential or punitive damages, or for
        any loss of data, profits or revenue, that comes from using or being unable to use the service.
      </P>
    ),
  },
  {
    id: 'ending',
    title: 'Ending access',
    body: <P>We may limit or block access for anyone who breaks these terms or puts the service or its users at risk.</P>,
  },
  {
    id: 'changes',
    title: 'Changes to these terms',
    body: (
      <P>
        We may change these terms from time to time. The date at the top shows the latest version, and using FreeTool after a change means you
        accept it. If a change is significant, we will say so on the site.
      </P>
    ),
  },
];

export const Terms = () => (
  <LegalPage
    page="terms"
    title={
      <>
        Fair use,
        <br />
        plainly put.
      </>
    }
    lead="These terms are the agreement between you and FreeTool when you use freetool.shop. We’ve kept them short and in plain words."
    updated="28 December 2026"
    line={TERMS_LINE}
    summary={[
      { title: 'Free to use.', line: 'For personal or work tasks, with no account.' },
      { title: 'Use it fairly.', line: 'Nothing unlawful, and no abusing the service.' },
      { title: 'No guarantees.', line: 'Tools come as they are, so check results that matter.' },
    ]}
    sections={SECTIONS}
  />
);
