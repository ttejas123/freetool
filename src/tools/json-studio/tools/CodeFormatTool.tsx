'use client';

/* Code formatter: Prettier, sql-formatter and our TOML/XML/cURL printers. Code is parsed, never run. */
import React, { useEffect, useRef, useState } from 'react';
import { FileCode2 } from 'lucide-react';
import { PanelSection } from '@/components/tools/Editor';
import { Choice, Note, Toggle } from '@/components/tools/PanelControls';
import { CODE_LANGS, SQL_DIALECTS, type CodeLang, type CodeFormatOptions } from '@/lib/devdata/codefmt';
import { TwoPane, type PaneOutput } from '../ui/TwoPane';
import { Label, Select, errMsg } from '../ui/bits';

const EXAMPLES: Partial<Record<CodeLang, string>> = {
  javascript: "const greet=(name)=>{if(!name){return 'Hello, stranger'}return `Hello, ${name}!`}\nexport default greet",
  typescript: 'interface User{id:number;name:string;tags?:string[]}\nexport function label(u:User):string{return `${u.name} (#${u.id})`}',
  html: '<!doctype html><html><head><title>Demo</title></head><body><main><h1>Hi</h1><p>Some <b>bold</b> text.</p></main></body></html>',
  css: '.card{display:flex;gap:8px;padding:16px}.card:hover{box-shadow:0 2px 8px rgba(0,0,0,.1)}',
  sql: "select o.id,c.name,sum(i.qty*i.price) as total from orders o join customers c on c.id=o.customer_id join items i on i.order_id=o.id where o.created_at>='2026-01-01' group by o.id,c.name order by total desc limit 10",
  graphql: 'query GetUser($id:ID!){user(id:$id){id name posts(first:5){edges{node{id title}}}}}',
  markdown: '#  Title\nSome *text* and a list:\n*  one\n*  two\n\n|a|b|\n|-|-|\n|1|2|',
  toml: '# app settings\ntitle="Demo"\n[server]\nhost="0.0.0.0"\nport=8080\n[[users]]\nname="ada"\nroles=["admin","dev"]',
  curl: `curl -X POST 'https://api.example.com/v1/items?draft=true' -H 'Content-Type: application/json' -H "Authorization: Bearer $TOKEN" --data '{"name":"Widget","price":9.99}' --compressed`,
  yaml: 'services:\n    web:\n        image: nginx\n        ports: ["80:80"]',
  scss: '$pad:8px;.nav{padding:$pad;a{color:red;&:hover{color:blue}}}',
};

export default function CodeFormatTool() {
  const [lang, setLang] = useState<CodeLang>('javascript');
  const [input, setInput] = useState('');
  const [o, setO] = useState<CodeFormatOptions>({ indent: 2, printWidth: 80, semi: true, singleQuote: false, trailingComma: 'all', sqlDialect: 'sql', keywordCase: 'upper' });
  const [out, setOut] = useState<PaneOutput>({ title: 'Formatted' });
  const seq = useRef(0);
  const info = CODE_LANGS.find((l) => l.id === lang)!;
  const isJs = ['javascript', 'typescript', 'jsx', 'tsx', 'vue'].includes(lang);
  const prettier = info.engine === 'prettier';

  useEffect(() => {
    const n = ++seq.current;
    if (!input.trim()) {
      setOut({ title: 'Formatted', text: '' });
      return;
    }
    const t = setTimeout(async () => {
      try {
        const { formatCode } = await import('@/lib/devdata/codefmt');
        const text = await formatCode(input, lang, o);
        if (n === seq.current) setOut({ title: `Formatted ${info.name}`, text, language: info.monaco, filename: `formatted.${info.ext}`, notes: lang === 'toml' ? ['Comments are kept; the result is checked to hold the same data.'] : [] });
      } catch (e) {
        if (n === seq.current) setOut({ title: `Formatted ${info.name}`, error: errMsg(e), text: '' });
      }
    }, input.length > 300_000 ? 500 : 250);
    return () => clearTimeout(t);
  }, [input, lang, o, info.name, info.monaco, info.ext]);

  const set = (patch: Partial<CodeFormatOptions>) => setO({ ...o, ...patch });

  const tabs = [
    {
      id: 'format',
      label: 'Format',
      icon: FileCode2,
      content: (
        <>
          <PanelSection title="Language">
            <Select id="cf-lang" label="Language" value={lang} onChange={setLang} options={CODE_LANGS.map((l) => ({ value: l.id, label: l.name }))} />
            {EXAMPLES[lang] && (
              <button type="button" className="mt-2 text-[13px] text-ft-purple dark:text-ft-violet hover:underline" onClick={() => setInput(EXAMPLES[lang]!)}>
                Load {info.name} example
              </button>
            )}
          </PanelSection>
          <PanelSection title="Settings">
            {lang !== 'curl' && (
              <Choice
                label="Indent"
                value={String(o.indent)}
                onChange={(v) => set({ indent: v === 'tab' ? 'tab' : Number(v) })}
                options={['2', '4', 'tab'].map((v) => ({ value: v, label: v === 'tab' ? 'Tab' : v }))}
              />
            )}
            {prettier && (
              <Choice
                label="Line width"
                value={o.printWidth ?? 80}
                onChange={(v) => set({ printWidth: v })}
                options={[80, 100, 120].map((n) => ({ value: n, label: String(n) }))}
              />
            )}
            {isJs && (
              <>
                <Toggle label="Semicolons" checked={o.semi !== false} onChange={(v) => set({ semi: v })} />
                <Toggle label="Single quotes" checked={!!o.singleQuote} onChange={(v) => set({ singleQuote: v })} />
                <Choice
                  label="Trailing commas"
                  value={o.trailingComma ?? 'all'}
                  onChange={(v) => set({ trailingComma: v as CodeFormatOptions['trailingComma'] })}
                  options={[
                    { value: 'all', label: 'All' },
                    { value: 'es5', label: 'ES5' },
                    { value: 'none', label: 'None' },
                  ]}
                />
              </>
            )}
            {lang === 'sql' && (
              <>
                <div className="py-2">
                  <Label htmlFor="cf-dialect">Dialect</Label>
                  <Select id="cf-dialect" value={o.sqlDialect ?? 'sql'} onChange={(v) => set({ sqlDialect: v })} options={SQL_DIALECTS.map((d) => ({ value: d.id, label: d.name }))} />
                </div>
                <Choice
                  label="Keywords"
                  value={o.keywordCase ?? 'upper'}
                  onChange={(v) => set({ keywordCase: v as CodeFormatOptions['keywordCase'] })}
                  options={[
                    { value: 'upper', label: 'UPPER' },
                    { value: 'lower', label: 'lower' },
                    { value: 'preserve', label: 'Keep' },
                  ]}
                />
              </>
            )}
            {lang === 'curl' && <Note>Splits the command into one option per line and quotes values safely for sh/bash. The command is never run.</Note>}
          </PanelSection>
          <PanelSection>
            <Note>Formatting only parses your code; nothing is executed or uploaded. Prettier, sql-formatter and the TOML and cURL printers run in your browser.</Note>
          </PanelSection>
        </>
      ),
    },
  ];

  return <TwoPane tabs={tabs} input={input} onInput={setInput} inLang={info.monaco} output={out} placeholder={`Paste ${info.name} code…`} footer={out.error ? <span className="text-red-700 dark:text-red-300">✕ {out.error}</span> : input.trim() ? <span className="text-emerald-700 dark:text-emerald-300">✓ Formatted</span> : 'Empty'} />;
}
