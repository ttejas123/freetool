'use client';

/*
 * cURL converter in the Canva-style editor:
 *   panels Language / Request / Examples on the left,
 *   a page with the cURL command and the code,
 *   Paste / Upload / Clear and a language picker in the top bar, Download and Copy on the right.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Code2, Search, ShieldCheck } from 'lucide-react';
import { SEOHelmet } from '@/components/SEOHelmet';
import { Editor, InfoTip, PanelSection } from '@/components/tools/Editor';
import { SelectField, Switch } from '@/components/tools/Studio';
import { ChoiceTile, CopyAction, DownloadAction, Page, PageSection, PageTextarea, TextInputButtons, ToggleRow, pageAction, saveText, usePageAspect, useWide } from '@/components/tools/TextKit';
import { cn } from '@/lib/utils';
import {
  EXAMPLES,
  LANGS,
  QUICK,
  bodyKind,
  bodyText,
  findLang,
  findSecrets,
  friendlyError,
  hideBasicAuth,
  hideSecrets,
  langLabel,
  looksLikeCurl,
  normalizeCurl,
  type Parsed,
} from './utils';

type Mod = Record<string, (curl: string) => [string, [string, string][]] | unknown>;
let modPromise: Promise<Mod> | null = null;
const loadCurlConverter = () => (modPromise ??= import('curlconverter').then((m) => m as unknown as Mod));

const LANG_KEY = 'ft:curl:lang';
const GROUPS = [...new Set(LANGS.map((l) => l.group))];

/** Key / value list for the Request panel. */
const Pairs = ({ rows, mask }: { rows: [string, string][]; mask?: (k: string, v: string) => boolean }) => (
  <dl className="divide-y divide-gray-100 dark:divide-white/5 text-[13px]">
    {rows.map(([k, v], i) => (
      <div key={`${k}${i}`} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 py-1.5">
        <dt className="truncate font-medium text-ft-ink dark:text-white" title={k}>
          {k}
        </dt>
        <dd className="truncate font-mono text-gray-600 dark:text-gray-300" title={mask?.(k, v) ? undefined : v}>
          {mask?.(k, v) ? '••••••' : v || <span className="text-gray-300">empty</span>}
        </dd>
      </div>
    ))}
  </dl>
);

export default function CurlConverter() {
  const [curl, setCurl] = useState('');
  const [langId, setLangId] = useState('python');
  const [hide, setHide] = useState(false);
  const [mod, setMod] = useState<Mod | null>(null);
  const [loadError, setLoadError] = useState('');
  const [note, setNote] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const wide = useWide();
  const aspect = usePageAspect(1.45, 0.55);
  const lang = findLang(langId);

  useEffect(() => {
    let live = true;
    const saved = localStorage.getItem(LANG_KEY);
    loadCurlConverter()
      .then((m) => {
        if (!live) return;
        setMod(m);
        if (saved && LANGS.some((l) => l.id === saved)) setLangId(saved);
      })
      .catch(() => live && setLoadError('The converter couldn’t load. Check your connection and refresh the page.'));
    return () => {
      live = false;
    };
  }, []);

  const pickLang = (id: string) => {
    setLangId(id);
    try {
      localStorage.setItem(LANG_KEY, id);
    } catch {
      /* private mode */
    }
  };

  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(() => setNote(''), 2600);
    return () => window.clearTimeout(t);
  }, [note]);

  const clean = useMemo(() => normalizeCurl(curl), [curl]);

  /** The parsed request (for the summary and for finding secrets). */
  const parsed = useMemo((): Parsed | null => {
    if (!mod || !looksLikeCurl(clean)) return null;
    try {
      const r = (mod.toJsonObjectWarn as (c: string) => [Parsed, unknown])(clean);
      return r[0];
    } catch {
      return null;
    }
  }, [mod, clean]);

  const secrets = useMemo(() => findSecrets(parsed), [parsed]);

  const result = useMemo((): { code: string; warnings: string[]; error: string } => {
    if (!clean) return { code: '', warnings: [], error: '' };
    if (!mod) return { code: '', warnings: [], error: '' };
    if (!looksLikeCurl(clean)) return { code: '', warnings: [], error: 'This doesn’t look like a cURL command. It should start with “curl”.' };
    try {
      const [code, warns] = (mod[lang.fn] as (c: string) => [string, [string, string][]])(clean);
      let out = code;
      if (hide) out = hideBasicAuth(hideSecrets(out, secrets), parsed);
      return { code: out, warnings: (warns ?? []).map((w) => w[1]), error: '' };
    } catch (e) {
      return { code: '', warnings: [], error: friendlyError(e instanceof Error ? e.message : String(e)) };
    }
  }, [mod, clean, lang, hide, secrets, parsed]);

  const loading = !mod && !loadError;
  const fileName = `request.${lang.ext}`;

  /* ---------- panels ---------- */

  const languagePanel = (
    <>
      <PanelSection>
        <ToggleRow title="Hide secrets" hint="Swaps tokens, cookies and passwords for YOUR_SECRET, so the code is safe to share">
          <Switch checked={hide} onChange={() => setHide(!hide)} label="Hide secrets" />
        </ToggleRow>
      </PanelSection>
      {GROUPS.map((g) => (
        <PanelSection key={g} title={g}>
          <div className="grid grid-cols-2 gap-2">
            {LANGS.filter((l) => l.group === g).map((l) => (
              <ChoiceTile key={l.id} selected={l.id === lang.id} onClick={() => pickLang(l.id)} title={l.name} hint={l.lib} />
            ))}
          </div>
        </PanelSection>
      ))}
    </>
  );

  const isSecretHeader = (k: string) => /^(authorization|proxy-authorization|cookie|x-api-key|api-key|apikey|x-auth-token|x-access-token)$/i.test(k);

  const requestPanel = !parsed ? (
    <p className="text-sm text-gray-500 dark:text-gray-400">{clean ? 'Fix the command to see what it sends.' : 'Paste a cURL command to see what it sends.'}</p>
  ) : (
    <>
      <PanelSection title="Call">
        <div className="flex items-start gap-2 min-w-0">
          <span className="shrink-0 rounded-md bg-ft-lilac px-2 py-0.5 text-xs font-semibold uppercase text-ft-purple">{parsed.method}</span>
          <span className="min-w-0 break-all font-mono text-[13px] text-ft-ink dark:text-white">{parsed.url}</span>
        </div>
        {(parsed.insecure || parsed.compressed) && (
          <p className="mt-2 text-xs text-gray-500">
            {[parsed.compressed && 'Asks for compressed replies', parsed.insecure && 'Skips the SSL check (-k)'].filter(Boolean).join(' · ')}
          </p>
        )}
      </PanelSection>
      {parsed.queries && Object.keys(parsed.queries).length > 0 && (
        <PanelSection title={`Query (${Object.keys(parsed.queries).length})`}>
          <Pairs rows={Object.entries(parsed.queries).map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : v])} mask={hide ? (k) => /(token|secret|key|password|sig)/i.test(k) : undefined} />
        </PanelSection>
      )}
      {parsed.headers && Object.keys(parsed.headers).length > 0 && (
        <PanelSection title={`Headers (${Object.keys(parsed.headers).length})`}>
          <Pairs rows={Object.entries(parsed.headers).map(([k, v]) => [k, v ?? ''])} mask={hide ? (k) => isSecretHeader(k) : undefined} />
        </PanelSection>
      )}
      {parsed.auth && (
        <PanelSection title="Sign-in">
          <Pairs
            rows={[
              ['Type', parsed.auth_type === 'basic' ? 'Username and password' : parsed.auth_type ?? 'Basic'],
              ['Username', parsed.auth.user],
              ['Password', parsed.auth.password],
            ]}
            mask={hide ? (k) => k === 'Password' : undefined}
          />
        </PanelSection>
      )}
      {(bodyKind(parsed) || parsed.files) && (
        <PanelSection title={`Body · ${bodyKind(parsed)}`}>
          {parsed.files && <Pairs rows={Object.entries(parsed.files).map(([k, v]) => [k, `file: ${v}`])} />}
          {bodyText(parsed) && <pre className="mt-1 max-h-56 overflow-auto rounded-xl bg-ft-mist dark:bg-white/5 p-3 font-mono text-[12.5px] whitespace-pre-wrap break-all text-ft-ink dark:text-white">{hide ? hideSecrets(bodyText(parsed), secrets) : bodyText(parsed)}</pre>}
        </PanelSection>
      )}
      {secrets.length > 0 && (
        <PanelSection>
          <div className="flex items-center justify-between gap-3 rounded-xl bg-ft-yellow/60 dark:bg-white/5 px-3.5 py-3 text-sm text-ft-ink dark:text-white">
            <span>
              {secrets.length} {secrets.length === 1 ? 'secret' : 'secrets'} found {hide ? 'and hidden' : ''}
            </span>
            {!hide && (
              <button type="button" onClick={() => setHide(true)} className="font-medium text-ft-purple hover:underline">
                Hide them
              </button>
            )}
          </div>
        </PanelSection>
      )}
    </>
  );

  const examplesPanel = (
    <>
      <PanelSection>
        <div className="grid grid-cols-2 gap-2">
          {EXAMPLES.map((e) => (
            <ChoiceTile key={e.id} selected={clean === normalizeCurl(e.curl)} onClick={() => setCurl(e.curl)} title={e.title} hint={e.hint} />
          ))}
        </div>
      </PanelSection>
      <PanelSection title="Copy a request from your browser" hint="Works in Chrome, Edge, Firefox and Safari">
        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-gray-600 dark:text-gray-300">
          <li>Open the page and press F12 (or right-click → Inspect).</li>
          <li>Go to the Network tab and do the action again.</li>
          <li>Right-click the request → Copy → Copy as cURL.</li>
          <li>Paste it here. Windows (cmd) copies work too.</li>
        </ol>
      </PanelSection>
    </>
  );

  /* ---------- page ---------- */

  const outputLabel = (
    <span className="inline-flex items-center gap-1.5">
      {langLabel(lang)}
      {result.warnings.length > 0 && <InfoTip text={result.warnings.join(' · ')} label="Notes about this code" />}
    </span>
  );

  const output = (
    <div
      aria-live="polite"
      className={cn(
        'flex-1 min-h-0 overflow-auto whitespace-pre font-mono text-[12.5px] sm:text-[13px] leading-relaxed select-text',
        result.error || loadError ? 'whitespace-pre-wrap font-sans text-[15px] text-[#be123c] dark:text-ft-pink' : result.code ? 'text-ft-ink dark:text-white' : 'text-gray-300 dark:text-gray-600',
      )}
    >
      {loadError || result.error || result.code || (loading && clean ? 'Loading the converter…' : 'Your code shows here.')}
    </div>
  );

  const page = (
    <Page onFile={(f) => f.text().then(setCurl)}>
      <div className={cn('flex-1 min-h-0 flex', wide ? 'flex-row' : 'flex-col')}>
        <PageSection label="cURL command" htmlFor="curl-in" className={wide ? 'basis-[42%] grow-0' : 'basis-[38%] grow-0'}>
          <PageTextarea id="curl-in" ref={inputRef} value={curl} onChange={setCurl} mono placeholder={'Paste a cURL command, like\ncurl https://api.example.com/items'} />
        </PageSection>
        <PageSection
          label={outputLabel}
          accent
          tint
          divider={!wide}
          className={cn('min-w-0', wide && 'border-l border-dashed border-gray-200 dark:border-white/10')}
          action={
            secrets.length > 0 ? (
              <button type="button" className={cn(pageAction, 'inline-flex items-center gap-1')} onClick={() => setHide(!hide)} aria-label={hide ? 'Show secrets' : 'Hide secrets'} aria-pressed={hide}>
                <ShieldCheck className={cn('w-3.5 h-3.5', hide && 'text-ft-purple')} />
                <span className="hidden sm:inline">{hide ? 'Secrets hidden' : 'Hide secrets'}</span>
              </button>
            ) : null
          }
        >
          {output}
        </PageSection>
      </div>
    </Page>
  );

  return (
    <div className="w-full">
      <SEOHelmet
        title="cURL to Code Converter — Python, JavaScript, Go, PHP and 30+ more"
        description="Turn a cURL command into ready-to-run code for Python, JavaScript, Node, Go, PHP, Java, C#, Rust and more. See what the request sends and hide tokens before you share."
      />
      <Editor
        hints="info"
        tabs={[
          { id: 'language', label: 'Language', icon: Code2, content: languagePanel },
          { id: 'request', label: 'Request', icon: Search, content: requestPanel },
          { id: 'examples', label: 'Examples', icon: BookOpen, content: examplesPanel },
        ]}
        aspect={aspect}
        toolbar={
          <>
            <TextInputButtons value={curl} onChange={setCurl} sample={EXAMPLES[1].curl} accept=".txt,.sh,.curl,text/*" onNote={setNote} focusRef={inputRef} />
            <SelectField
              id="curl-lang"
              value={lang.id}
              onChange={pickLang}
              className="w-40 sm:w-48"
              options={[...LANGS.filter((l) => QUICK.includes(l.id)), ...LANGS.filter((l) => !QUICK.includes(l.id))].map((l) => ({ value: l.id, label: langLabel(l) }))}
            />
          </>
        }
        actions={
          <>
            <DownloadAction onClick={() => saveText(result.code, fileName)} disabled={!result.code} />
            <CopyAction text={result.code} label="Copy code" />
          </>
        }
        canvas={page}
        footer={note || (result.code ? `${(parsed?.method ?? '').toUpperCase()} ${parsed?.url ?? ''} · ${result.code.split('\n').length} lines of ${lang.name}`.trim() : 'Converted on your device. Tokens and cookies never leave it.')}
      />
    </div>
  );
}
