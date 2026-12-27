'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import QRCodeStyling, { type CornerDotType, type CornerSquareType, type DotType, type ErrorCorrectionLevel, type Options } from 'qr-code-styling';
import { jsPDF } from 'jspdf';
import chroma from 'chroma-js';
import { Check, Copy, Download, FileText, ImagePlus, Link as LinkIcon, Mail, MessageCircle, Palette, Phone, Shapes, User, Wifi } from 'lucide-react';
import { useFilePaste } from '@/hooks/useFilePaste';
import { SEOHelmet } from '@/components/SEOHelmet';
import { Editor, PanelSection, ToolbarSegment, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { ColourField, OptionButton, SliderRow, Switch, fieldClass, rowTitle } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';

/*
 * QR codes in the Canva-style editor:
 *   panels Content / Styles / Colours / Logo on the left, the live code in the middle,
 *   file type and size in the top bar, Copy and Download on the right.
 */

type QrType = 'url' | 'text' | 'email' | 'phone' | 'whatsapp' | 'wifi' | 'vcard';
type Format = 'png' | 'svg' | 'pdf';
type Size = 'small' | 'medium' | 'large';

interface Look {
  dot: DotType;
  corner: CornerSquareType;
  cornerDot: CornerDotType;
  fg: string;
  fade: boolean;
  fg2: string;
  angle: number;
  corners: string;
  bg: string;
  clear: boolean;
}

const QR_TYPES: { id: QrType; label: string; icon: typeof LinkIcon }[] = [
  { id: 'url', label: 'Link', icon: LinkIcon },
  { id: 'text', label: 'Text', icon: FileText },
  { id: 'email', label: 'Email', icon: Mail },
  { id: 'phone', label: 'Phone', icon: Phone },
  { id: 'whatsapp', label: 'WhatsApp', icon: MessageCircle },
  { id: 'wifi', label: 'WiFi', icon: Wifi },
  { id: 'vcard', label: 'Contact', icon: User },
];

const STYLES: { name: string; look: Look }[] = [
  { name: 'Classic', look: { dot: 'square', corner: 'square', cornerDot: 'square', fg: '#000000', fade: false, fg2: '#000000', angle: 0, corners: '#000000', bg: '#ffffff', clear: false } },
  { name: 'Studio', look: { dot: 'rounded', corner: 'extra-rounded', cornerDot: 'dot', fg: '#5b2be0', fade: false, fg2: '#5b2be0', angle: 0, corners: '#17161c', bg: '#ffffff', clear: false } },
  { name: 'Soft dots', look: { dot: 'dots', corner: 'extra-rounded', cornerDot: 'dot', fg: '#17161c', fade: false, fg2: '#17161c', angle: 0, corners: '#17161c', bg: '#f3f1f8', clear: false } },
  { name: 'Lime', look: { dot: 'classy-rounded', corner: 'extra-rounded', cornerDot: 'square', fg: '#17161c', fade: false, fg2: '#17161c', angle: 0, corners: '#17161c', bg: '#d4fbb6', clear: false } },
  { name: 'Sunset', look: { dot: 'extra-rounded', corner: 'extra-rounded', cornerDot: 'dot', fg: '#be123c', fade: true, fg2: '#f97316', angle: 45, corners: '#9d174d', bg: '#fff7ed', clear: false } },
  { name: 'Ocean', look: { dot: 'rounded', corner: 'extra-rounded', cornerDot: 'dot', fg: '#0c4a6e', fade: true, fg2: '#0284c7', angle: 90, corners: '#0c4a6e', bg: '#f0f9ff', clear: false } },
  { name: 'Candy', look: { dot: 'dots', corner: 'dot', cornerDot: 'dot', fg: '#db2777', fade: true, fg2: '#7c3aed', angle: 135, corners: '#7c3aed', bg: '#ffffff', clear: false } },
  { name: 'Elegant', look: { dot: 'classy', corner: 'square', cornerDot: 'square', fg: '#27272a', fade: false, fg2: '#27272a', angle: 0, corners: '#27272a', bg: '#fafaf9', clear: false } },
];

const PATTERNS: { id: DotType; label: string }[] = [
  { id: 'square', label: 'Square' },
  { id: 'dots', label: 'Dots' },
  { id: 'rounded', label: 'Rounded' },
  { id: 'extra-rounded', label: 'Soft' },
  { id: 'classy', label: 'Classy' },
  { id: 'classy-rounded', label: 'Classy soft' },
];
const CORNERS: { id: CornerSquareType; label: string }[] = [
  { id: 'square', label: 'Square' },
  { id: 'extra-rounded', label: 'Rounded' },
  { id: 'dot', label: 'Circle' },
];
const CORNER_DOTS: { id: CornerDotType; label: string }[] = [
  { id: 'square', label: 'Square' },
  { id: 'dot', label: 'Circle' },
];
const SAFETY: { id: ErrorCorrectionLevel; label: string }[] = [
  { id: 'L', label: 'Low' },
  { id: 'M', label: 'Medium' },
  { id: 'Q', label: 'High' },
  { id: 'H', label: 'Highest' },
];
const SIZES: Record<Size, number> = { small: 512, medium: 1024, large: 2048 };

/** WiFi codes need ; , : \ and " escaped. */
const wifiEscape = (s: string) => s.replace(/([\\;,:"])/g, '\\$1');

/** qr-code-styling options for a size. Margins are kept in proportion so every size looks the same. */
const buildOptions = (look: Look, data: string, w: number, extra: { logo: string; logoSize: number; logoSpace: number; margin: number; safety: ErrorCorrectionLevel }): Options => {
  const k = w / 300;
  return {
    width: w,
    height: w,
    data: data || ' ',
    margin: Math.round(extra.margin * k),
    qrOptions: { typeNumber: 0, mode: 'Byte', errorCorrectionLevel: extra.safety },
    dotsOptions: look.fade
      ? { type: look.dot, gradient: { type: 'linear', rotation: (look.angle * Math.PI) / 180, colorStops: [{ offset: 0, color: look.fg }, { offset: 1, color: look.fg2 }] } }
      : { type: look.dot, color: look.fg },
    cornersSquareOptions: { type: look.corner, color: look.corners },
    cornersDotOptions: { type: look.cornerDot, color: look.corners },
    backgroundOptions: { color: look.clear ? 'transparent' : look.bg },
    image: extra.logo || undefined,
    imageOptions: { crossOrigin: 'anonymous', margin: Math.round(extra.logoSpace * k), imageSize: extra.logoSize / 100, hideBackgroundDots: true },
  };
};

/** A small live picture of a style, drawn with its own colours. */
const StyleThumb = ({ look }: { look: Look }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const q = new QRCodeStyling({ ...buildOptions(look, 'https://freetool.shop', 120, { logo: '', logoSize: 30, logoSpace: 0, margin: 8, safety: 'L' }), type: 'svg' });
    el.innerHTML = '';
    q.append(el);
  }, [look]);
  return <div ref={ref} aria-hidden className="w-full aspect-square [&_svg]:w-full [&_svg]:h-full" style={{ background: look.bg }} />;
};

export default function QrGenerator() {
  const [type, setType] = useState<QrType>('url');
  const [url, setUrl] = useState('https://freetool.shop');
  const [text, setText] = useState('');
  const [email, setEmail] = useState({ to: '', subject: '', body: '' });
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState({ phone: '', message: '' });
  const [wifi, setWifi] = useState({ ssid: '', password: '', encryption: 'WPA', hidden: false });
  const [vcard, setVcard] = useState({ firstName: '', lastName: '', org: '', title: '', phone: '', email: '', url: '' });

  const [look, setLook] = useState<Look>(STYLES[1].look);
  const [logo, setLogo] = useState('');
  const [logoSize, setLogoSize] = useState(30);
  const [logoSpace, setLogoSpace] = useState(5);
  const [margin, setMargin] = useState(12);
  const [safety, setSafety] = useState<ErrorCorrectionLevel>('H');
  const [format, setFormat] = useState<Format>('png');
  const [size, setSize] = useState<Size>('medium');
  const [copied, setCopied] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const qrRef = useRef<QRCodeStyling | null>(null);
  const logoInput = useRef<HTMLInputElement>(null);

  const data = useMemo(() => {
    switch (type) {
      case 'url':
        return url.trim();
      case 'text':
        return text;
      case 'email':
        return email.to || email.subject || email.body ? `mailto:${email.to}?subject=${encodeURIComponent(email.subject)}&body=${encodeURIComponent(email.body)}` : '';
      case 'phone':
        return phone ? `tel:${phone.replace(/[^\d+]/g, '')}` : '';
      case 'whatsapp':
        return whatsapp.phone ? `https://wa.me/${whatsapp.phone.replace(/\D/g, '')}${whatsapp.message ? `?text=${encodeURIComponent(whatsapp.message)}` : ''}` : '';
      case 'wifi':
        return wifi.ssid ? `WIFI:T:${wifi.encryption};S:${wifiEscape(wifi.ssid)};P:${wifi.encryption === 'nopass' ? '' : wifiEscape(wifi.password)};${wifi.hidden ? 'H:true;' : ''};` : '';
      case 'vcard': {
        const v = vcard;
        if (!Object.values(v).some(Boolean)) return '';
        return [
          'BEGIN:VCARD',
          'VERSION:3.0',
          `N:${v.lastName};${v.firstName}`,
          `FN:${`${v.firstName} ${v.lastName}`.trim()}`,
          v.org && `ORG:${v.org}`,
          v.title && `TITLE:${v.title}`,
          v.phone && `TEL;TYPE=CELL:${v.phone}`,
          v.email && `EMAIL:${v.email}`,
          v.url && `URL:${v.url}`,
          'END:VCARD',
        ]
          .filter(Boolean)
          .join('\n');
      }
    }
  }, [type, url, text, email, phone, whatsapp, wifi, vcard]);

  const extra = useMemo(() => ({ logo, logoSize, logoSpace, margin, safety }), [logo, logoSize, logoSpace, margin, safety]);

  // live preview, drawn at 600 px and scaled to the picture box
  useEffect(() => {
    const opts = buildOptions(look, data, 600, extra);
    if (!qrRef.current) {
      qrRef.current = new QRCodeStyling({ ...opts, type: 'canvas' });
      if (stageRef.current) {
        stageRef.current.innerHTML = '';
        qrRef.current.append(stageRef.current);
      }
    } else qrRef.current.update(opts);
  }, [look, data, extra]);

  const readLogo = (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const r = new FileReader();
    r.onload = (e) => setLogo(e.target?.result as string);
    r.readAsDataURL(file);
  };
  useFilePaste((files) => files[0] && readLogo(files[0]));

  const exporter = (kind: 'canvas' | 'svg') => new QRCodeStyling({ ...buildOptions(look, data, SIZES[size], extra), type: kind });

  const download = async () => {
    const name = `qr-code-${SIZES[size]}`;
    if (format === 'svg') return exporter('svg').download({ name: 'qr-code', extension: 'svg' });
    if (format === 'png') return exporter('canvas').download({ name, extension: 'png' });
    const blob = (await exporter('canvas').getRawData('png')) as Blob | null;
    if (!blob) return;
    const url = await new Promise<string>((res) => {
      const r = new FileReader();
      r.onload = (e) => res(e.target?.result as string);
      r.readAsDataURL(blob);
    });
    const doc = new jsPDF();
    doc.addImage(url, 'PNG', 40, 40, 130, 130);
    doc.save(`${name}.pdf`);
  };

  const copyImage = async () => {
    try {
      const blob = (await exporter('canvas').getRawData('png')) as Blob | null;
      if (!blob) return;
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked */
    }
  };

  const set = (patch: Partial<Look>) => setLook((l) => ({ ...l, ...patch }));
  const activeStyle = STYLES.find((s) => JSON.stringify(s.look) === JSON.stringify(look))?.name;
  const contrast = look.clear ? 21 : Math.min(chroma.contrast(look.fg, look.bg), look.fade ? chroma.contrast(look.fg2, look.bg) : 21, chroma.contrast(look.corners, look.bg));
  const inverted = !look.clear && chroma(look.bg).luminance() < chroma(look.fg).luminance();

  /* ---------- panels ---------- */

  const input = (id: string, label: string, value: string, onChange: (v: string) => void, placeholder = '', kind = 'text') => (
    <label htmlFor={id} className="block">
      <span className="block mb-2 text-sm text-gray-600 dark:text-gray-400">{label}</span>
      <input id={id} type={kind} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={fieldClass} />
    </label>
  );
  const area = (id: string, label: string, value: string, onChange: (v: string) => void, placeholder = '') => (
    <label htmlFor={id} className="block">
      <span className="block mb-2 text-sm text-gray-600 dark:text-gray-400">{label}</span>
      <textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} rows={4} className={cn(fieldClass, 'h-auto py-3 resize-none')} />
    </label>
  );

  const contentPanel = (
    <>
      <PanelSection title="What should it open?">
        <div className="grid grid-cols-4 gap-2">
          {QR_TYPES.map((t) => {
            const on = type === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setType(t.id)}
                aria-pressed={on}
                className={cn(
                  'flex flex-col items-center gap-1.5 rounded-xl border-[1.5px] px-1 py-2.5 text-xs font-medium transition-colors',
                  on ? 'border-ft-purple ring-4 ring-ft-purple/15 text-ft-purple dark:text-ft-violet' : 'border-gray-200 dark:border-white/10 text-gray-700 dark:text-gray-300 hover:border-gray-900 dark:hover:border-white',
                )}
              >
                <t.icon className="w-4 h-4" strokeWidth={1.8} />
                {t.label}
              </button>
            );
          })}
        </div>
      </PanelSection>
      <PanelSection>
        <div className="grid gap-4">
          {type === 'url' && input('qr-url', 'Link', url, setUrl, 'https://yourwebsite.com', 'url')}
          {type === 'text' && area('qr-text', 'Message', text, setText, 'Write your message here')}
          {type === 'email' && (
            <>
              {input('qr-email-to', 'Send to', email.to, (v) => setEmail({ ...email, to: v }), 'hello@example.com', 'email')}
              {input('qr-email-subj', 'Subject', email.subject, (v) => setEmail({ ...email, subject: v }), 'Subject line')}
              {area('qr-email-body', 'Message', email.body, (v) => setEmail({ ...email, body: v }), 'Email text')}
            </>
          )}
          {type === 'phone' && input('qr-phone', 'Phone number with country code', phone, setPhone, '+44 7700 900123', 'tel')}
          {type === 'whatsapp' && (
            <>
              {input('qr-wa-phone', 'WhatsApp number with country code', whatsapp.phone, (v) => setWhatsapp({ ...whatsapp, phone: v }), '+44 7700 900123', 'tel')}
              {area('qr-wa-msg', 'Message (optional)', whatsapp.message, (v) => setWhatsapp({ ...whatsapp, message: v }), 'Hi! I found you through your QR code')}
            </>
          )}
          {type === 'wifi' && (
            <>
              {input('qr-wifi-ssid', 'Network name', wifi.ssid, (v) => setWifi({ ...wifi, ssid: v }), 'Home WiFi')}
              {wifi.encryption !== 'nopass' && input('qr-wifi-pass', 'Password', wifi.password, (v) => setWifi({ ...wifi, password: v }), '••••••••', 'password')}
              <div>
                <span className="block mb-2 text-sm text-gray-600 dark:text-gray-400">Security</span>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    ['WPA', 'WPA/WPA2'],
                    ['WEP', 'WEP'],
                    ['nopass', 'None'],
                  ].map(([id, label]) => (
                    <OptionButton key={id} selected={wifi.encryption === id} onClick={() => setWifi({ ...wifi, encryption: id })} className="text-sm px-1">
                      {label}
                    </OptionButton>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-gray-700 dark:text-gray-300">Hidden network</span>
                <Switch checked={wifi.hidden} onChange={() => setWifi({ ...wifi, hidden: !wifi.hidden })} label="Hidden network" />
              </div>
            </>
          )}
          {type === 'vcard' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                {input('qr-vc-first', 'First name', vcard.firstName, (v) => setVcard({ ...vcard, firstName: v }))}
                {input('qr-vc-last', 'Last name', vcard.lastName, (v) => setVcard({ ...vcard, lastName: v }))}
              </div>
              {input('qr-vc-phone', 'Phone', vcard.phone, (v) => setVcard({ ...vcard, phone: v }), '', 'tel')}
              {input('qr-vc-email', 'Email', vcard.email, (v) => setVcard({ ...vcard, email: v }), '', 'email')}
              <div className="grid grid-cols-2 gap-3">
                {input('qr-vc-org', 'Company', vcard.org, (v) => setVcard({ ...vcard, org: v }))}
                {input('qr-vc-title', 'Job title', vcard.title, (v) => setVcard({ ...vcard, title: v }))}
              </div>
              {input('qr-vc-url', 'Website', vcard.url, (v) => setVcard({ ...vcard, url: v }), '', 'url')}
            </>
          )}
        </div>
      </PanelSection>
    </>
  );

  const stylesPanel = (
    <>
      <PanelSection title="Ready styles">
        <div className="grid grid-cols-2 gap-2">
          {STYLES.map((s) => {
            const on = activeStyle === s.name;
            return (
              <button
                key={s.name}
                type="button"
                onClick={() => setLook(s.look)}
                aria-pressed={on}
                className={cn(
                  'rounded-xl overflow-hidden border-[1.5px] text-left transition-colors',
                  on ? 'border-ft-purple ring-4 ring-ft-purple/15' : 'border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white',
                )}
              >
                <span className="block p-3" style={{ background: s.look.bg }}>
                  <StyleThumb look={s.look} />
                </span>
                <span className={cn('block px-3 py-2 text-sm font-medium', on ? 'text-ft-purple dark:text-ft-violet' : 'text-gray-700 dark:text-gray-300')}>{s.name}</span>
              </button>
            );
          })}
        </div>
      </PanelSection>
      <PanelSection title="Pattern">
        <div className="grid grid-cols-3 gap-2">
          {PATTERNS.map((p) => (
            <OptionButton key={p.id} selected={look.dot === p.id} onClick={() => set({ dot: p.id })} className="text-sm px-1">
              {p.label}
            </OptionButton>
          ))}
        </div>
      </PanelSection>
      <PanelSection title="Corner frames">
        <div className="grid grid-cols-3 gap-2">
          {CORNERS.map((c) => (
            <OptionButton key={c.id} selected={look.corner === c.id} onClick={() => set({ corner: c.id })} className="text-sm px-1">
              {c.label}
            </OptionButton>
          ))}
        </div>
        <p className="mt-4 mb-2 text-sm text-gray-600 dark:text-gray-400">Corner centres</p>
        <div className="grid grid-cols-3 gap-2">
          {CORNER_DOTS.map((c) => (
            <OptionButton key={c.id} selected={look.cornerDot === c.id} onClick={() => set({ cornerDot: c.id })} className="text-sm px-1">
              {c.label}
            </OptionButton>
          ))}
        </div>
      </PanelSection>
      <PanelSection>
        <SliderRow id="qr-margin" title="White space around" value={margin} display={`${margin}`} min={0} max={40} onChange={setMargin} />
        <div className="pb-2">
          <p className={cn(rowTitle, 'mb-1')}>Scan safety</p>
          <p className="mb-3 text-sm text-gray-500 dark:text-gray-400">Higher still scans when part of the code is covered. Use Highest with a logo.</p>
          <div className="grid grid-cols-4 gap-2">
            {SAFETY.map((s) => (
              <OptionButton key={s.id} selected={safety === s.id} onClick={() => setSafety(s.id)} className="text-[13px] px-1">
                {s.label}
              </OptionButton>
            ))}
          </div>
        </div>
      </PanelSection>
    </>
  );

  const coloursPanel = (
    <>
      <PanelSection>
        <div className="grid gap-4">
          <ColourField id="qr-fg" label="Pattern" value={look.fg} onChange={(v) => set({ fg: v })} />
          <div className="flex items-center justify-between">
            <span className={rowTitle}>Fade to a second colour</span>
            <Switch checked={look.fade} onChange={() => set({ fade: !look.fade })} label="Fade to a second colour" />
          </div>
          {look.fade && (
            <>
              <ColourField id="qr-fg2" label="Fade to" value={look.fg2} onChange={(v) => set({ fg2: v })} />
              <SliderRow id="qr-angle" title="Fade direction" value={look.angle} display={`${look.angle}°`} min={0} max={360} onChange={(v) => set({ angle: v })} />
            </>
          )}
          <ColourField id="qr-corners" label="Corners" value={look.corners} onChange={(v) => set({ corners: v })} />
        </div>
      </PanelSection>
      <PanelSection>
        <div className="grid gap-4">
          <div className="flex items-center justify-between">
            <span className={rowTitle}>See-through background</span>
            <Switch checked={look.clear} onChange={() => set({ clear: !look.clear })} label="See-through background" />
          </div>
          {!look.clear && <ColourField id="qr-bg" label="Background" value={look.bg} onChange={(v) => set({ bg: v })} />}
          <button type="button" onClick={() => set({ corners: look.fg })} className={toolbarSecondary}>
            Match corners to pattern
          </button>
        </div>
      </PanelSection>
    </>
  );

  const logoPanel = (
    <PanelSection hint="Add your logo to the middle. You can also paste one.">
      {logo ? (
        <div className="flex items-center gap-3">
          <img src={logo} alt="Your logo" className="w-16 h-16 rounded-xl object-contain bg-ft-mist p-2" />
          <button type="button" onClick={() => logoInput.current?.click()} className={toolbarSecondary}>
            Replace
          </button>
          <button type="button" onClick={() => setLogo('')} className={toolbarSecondary}>
            Remove
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => logoInput.current?.click()}
          className="w-full h-36 rounded-xl border-2 border-dashed border-gray-300 dark:border-white/20 flex flex-col items-center justify-center gap-2 text-sm text-gray-500 hover:border-ft-purple hover:bg-ft-lilac/40 transition-colors"
        >
          <ImagePlus className="w-7 h-7 text-ft-purple" strokeWidth={1.6} />
          Choose or paste a logo
        </button>
      )}
      <input
        ref={logoInput}
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={(e) => {
          if (e.target.files?.[0]) readLogo(e.target.files[0]);
          e.target.value = '';
        }}
      />
      {logo && (
        <>
          <SliderRow id="qr-logo-size" title="Logo size" value={logoSize} display={`${logoSize}%`} min={10} max={50} onChange={setLogoSize} />
          <SliderRow id="qr-logo-space" title="Space around logo" value={logoSpace} display={`${logoSpace}`} min={0} max={20} onChange={setLogoSpace} />
          {safety !== 'H' && (
            <button type="button" onClick={() => setSafety('H')} className={cn(toolbarSecondary, 'w-full')}>
              Set scan safety to Highest
            </button>
          )}
        </>
      )}
    </PanelSection>
  );

  const warning = !data
    ? 'Add your content to make the code work.'
    : contrast < 3
      ? 'The colours are close. Some phones may not scan it.'
      : inverted
        ? 'Light code on dark works on most phones, not all.'
        : logo && safety !== 'H'
          ? 'With a logo, set scan safety to Highest.'
          : null;

  return (
    <div className="w-full">
      <SEOHelmet
        title="Free QR Code Generator with Logo — Links, WiFi, WhatsApp, Contacts"
        description="Make a QR code for a link, WiFi, WhatsApp, email or contact card. Pick a style, add colours and your logo, and download PNG, SVG or PDF. Free and never expires."
      />
      <Editor
        tabs={[
          { id: 'content', label: 'Content', icon: LinkIcon, content: contentPanel },
          { id: 'styles', label: 'Styles', icon: Shapes, content: stylesPanel },
          { id: 'colours', label: 'Colours', icon: Palette, content: coloursPanel },
          { id: 'logo', label: 'Logo', icon: ImagePlus, content: logoPanel },
        ]}
        aspect={1}
        canvasClassName={cn(look.clear && "bg-[conic-gradient(#eee_25%,#fff_0_50%,#eee_0_75%,#fff_0)] bg-[length:20px_20px]")}
        toolbar={
          <>
            <ToolbarSegment
              label="File type"
              value={format}
              onChange={setFormat}
              options={[
                { value: 'png', label: 'PNG' },
                { value: 'svg', label: 'SVG' },
                { value: 'pdf', label: 'PDF' },
              ]}
            />
            {format !== 'svg' && (
              <ToolbarSegment
                label="Size"
                value={size}
                onChange={setSize}
                options={[
                  { value: 'small', label: 'S', title: '512 px' },
                  { value: 'medium', label: 'M', title: '1024 px' },
                  { value: 'large', label: 'L', title: '2048 px' },
                ]}
              />
            )}
          </>
        }
        actions={
          <>
            <button type="button" onClick={copyImage} className={toolbarSecondary} title="Copy the picture">
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy'}</span>
            </button>
            <button type="button" onClick={download} className={toolbarPrimary}>
              <Download className="w-4 h-4" />
              Download
            </button>
          </>
        }
        canvas={<div ref={stageRef} className="absolute inset-0 [&_canvas]:!w-full [&_canvas]:!h-full" />}
        footer={warning ? <span className="text-[#b45309] dark:text-amber-300">{warning}</span> : 'Scans with any phone camera · Never expires'}
      />
    </div>
  );
}
