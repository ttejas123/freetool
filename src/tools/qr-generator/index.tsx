'use client';

import { useState, useRef, useEffect } from 'react';
import { useFilePaste } from '@/hooks/useFilePaste';
import QRCodeStyling, { 
  type TypeNumber, 
  type Mode, 
  type ErrorCorrectionLevel, 
  type DotType, 
  type CornerSquareType, 
  type CornerDotType,
  type FileExtension
} from 'qr-code-styling';
import { jsPDF } from 'jspdf';
import { SEOHelmet } from '@/components/SEOHelmet';
import { Input, Textarea } from '@/components/ui/Input';
import { Workspace, StepPanel, SubPanel, Field, Choice, ColorField, selectClass, rangeClass } from '@/components/tools/Workspace';
import { 
  Download, 
  Link as LinkIcon, 
  FileText, 
  Mail, 
  Phone, 
  MessageCircle, 
  Wifi, 
  User, 
  Upload
} from 'lucide-react';
import { cn } from '@/lib/utils';

type QrType = 'url' | 'text' | 'email' | 'phone' | 'whatsapp' | 'wifi' | 'vcard';

export default function QrGenerator() {
  const [type, setType] = useState<QrType>('url');
  const [options, setOptions] = useState({
    width: 300,
    height: 300,
    margin: 10,
    dotsOptions: {
      color: '#000000',
      type: 'square' as DotType,
      gradient: {
        type: 'linear' as 'linear' | 'radial',
        rotation: 0,
        colorStops: [
          { offset: 0, color: '#000000' },
          { offset: 1, color: '#000000' }
        ]
      }
    },
    backgroundOptions: {
      color: '#ffffff',
    },
    imageOptions: {
      crossOrigin: 'anonymous',
      margin: 5,
      imageSize: 0.4
    },
    cornersSquareOptions: {
      color: '#000000',
      type: 'square' as CornerSquareType,
    },
    cornersDotOptions: {
      color: '#000000',
      type: 'square' as CornerDotType,
    },
    qrOptions: {
      typeNumber: 0 as TypeNumber,
      mode: 'Byte' as Mode,
      errorCorrectionLevel: 'H' as ErrorCorrectionLevel
    },
    image: '',
  });

  // Specific data for each type
  const [urlData, setUrlData] = useState('https://example.com');
  const [textData, setTextData] = useState('');
  const [emailData, setEmailData] = useState({ to: '', subject: '', body: '' });
  const [phoneData, setPhoneData] = useState('');
  const [whatsappData, setWhatsappData] = useState({ phone: '', message: '' });
  const [wifiData, setWifiData] = useState({ ssid: '', password: '', encryption: 'WPA' });
  const [vcardData, setVcardData] = useState({ 
    firstName: '', lastName: '', org: '', title: '', phone: '', email: '', url: '', address: '' 
  });
  const [format, setFormat] = useState<'png' | 'svg' | 'pdf'>('png');

  const qrRef = useRef<HTMLDivElement>(null);
  const [qrCode, setQrCode] = useState<QRCodeStyling | null>(null);

  useEffect(() => {
    setQrCode(new QRCodeStyling(options));
  }, []);

  useFilePaste((files) => {
    const file = files[0];
    if (file && file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (event) => {
        setOptions(prev => ({ ...prev, image: event.target?.result as string }));
      };
      reader.readAsDataURL(file);
    }
  });

  // Update QR when content or options change
  useEffect(() => {
    let finalContent = '';
    switch (type) {
      case 'url': finalContent = urlData; break;
      case 'text': finalContent = textData; break;
      case 'email': finalContent = `mailto:${emailData.to}?subject=${encodeURIComponent(emailData.subject)}&body=${encodeURIComponent(emailData.body)}`; break;
      case 'phone': finalContent = `tel:${phoneData}`; break;
      case 'whatsapp': finalContent = `https://wa.me/${phoneData.replace(/\+/g, '')}?text=${encodeURIComponent(whatsappData.message)}`; break;
      case 'wifi': finalContent = `WIFI:S:${wifiData.ssid};T:${wifiData.encryption};P:${wifiData.password};;`; break;
      case 'vcard': 
        finalContent = `BEGIN:VCARD\nVERSION:3.0\nN:${vcardData.lastName};${vcardData.firstName}\nFN:${vcardData.firstName} ${vcardData.lastName}\nORG:${vcardData.org}\nTITLE:${vcardData.title}\nTEL;TYPE=CELL:${vcardData.phone}\nEMAIL:${vcardData.email}\nURL:${vcardData.url}\nADR:;;${vcardData.address}\nEND:VCARD`;
        break;
    }
    if (!qrCode) return;

    qrCode.update({ 
      ...options,
      data: finalContent || ' ' 
    });
  }, [type, urlData, textData, emailData, phoneData, whatsappData, wifiData, vcardData, options, qrCode]);

  useEffect(() => {
    if (qrRef.current && qrCode) {
      qrRef.current.innerHTML = '';
      qrCode.append(qrRef.current);
    }
  }, [qrCode]);

  const onImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        setOptions(prev => ({ ...prev, image: event.target?.result as string }));
      };
      reader.readAsDataURL(file);
    }
  };

  const download = (ext: FileExtension | 'pdf') => {
    if (!qrCode) return;

    if (ext === 'pdf') {
      const doc = new jsPDF();
      qrCode.getRawData('png').then((blob) => {
        if (blob) {
          const reader = new FileReader();
          reader.onload = (e) => {
            const imgData = e.target?.result as string;
            doc.addImage(imgData, 'PNG', 40, 40, 130, 130);
            doc.save('qr-code.pdf');
          };
          reader.readAsDataURL(blob as Blob);
        }
      });
    } else {
      qrCode.download({ name: 'qr-code', extension: ext as FileExtension });
    }
  };

  const qrTypes = [
    { id: 'url', icon: LinkIcon, label: 'URL' },
    { id: 'text', icon: FileText, label: 'Text' },
    { id: 'email', icon: Mail, label: 'Email' },
    { id: 'phone', icon: Phone, label: 'Phone' },
    { id: 'whatsapp', icon: MessageCircle, label: 'WhatsApp' },
    { id: 'wifi', icon: Wifi, label: 'WiFi' },
    { id: 'vcard', icon: User, label: 'vCard' },
  ] as const;

  const patterns: { id: DotType; label: string }[] = [
    { id: 'square', label: 'Square' },
    { id: 'dots', label: 'Dots' },
    { id: 'rounded', label: 'Rounded' },
    { id: 'extra-rounded', label: 'Extra Rounded' },
    { id: 'classy', label: 'Classy' },
    { id: 'classy-rounded', label: 'Classy Rounded' },
  ];

  const cornerSquares: { id: CornerSquareType; label: string }[] = [
    { id: 'square', label: 'Square' },
    { id: 'dot', label: 'Dot' },
    { id: 'extra-rounded', label: 'Extra Rounded' },
  ];

  const fieldInput = (id: string, label: string, value: string, onChange: (v: string) => void, placeholder = '', type = 'text', className = '') => (
    <Field label={label} htmlFor={id} className={className}>
      <Input id={id} type={type} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </Field>
  );

  const contentFields = (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {type === 'url' && fieldInput('qr-url', 'Link', urlData, setUrlData, 'https://yourwebsite.com', 'text', 'md:col-span-2')}

      {type === 'text' && (
        <Field label="Message" htmlFor="qr-text" className="md:col-span-2">
          <Textarea id="qr-text" value={textData} onChange={(e) => setTextData(e.target.value)} placeholder="Write your message here…" className="min-h-[120px]" />
        </Field>
      )}

      {type === 'email' && (
        <>
          {fieldInput('qr-email-to', 'Send to', emailData.to, (v) => setEmailData({ ...emailData, to: v }), 'hello@example.com', 'email', 'md:col-span-2')}
          {fieldInput('qr-email-subj', 'Subject', emailData.subject, (v) => setEmailData({ ...emailData, subject: v }), 'Subject line', 'text', 'md:col-span-2')}
          <Field label="Message" htmlFor="qr-email-body" className="md:col-span-2">
            <Textarea id="qr-email-body" value={emailData.body} onChange={(e) => setEmailData({ ...emailData, body: e.target.value })} placeholder="Email text…" />
          </Field>
        </>
      )}

      {type === 'wifi' && (
        <>
          {fieldInput('qr-wifi-ssid', 'Network name', wifiData.ssid, (v) => setWifiData({ ...wifiData, ssid: v }), 'Home WiFi')}
          {fieldInput('qr-wifi-pass', 'Password', wifiData.password, (v) => setWifiData({ ...wifiData, password: v }), '••••••••', 'password')}
          <Field label="Security" htmlFor="qr-wifi-enc">
            <select id="qr-wifi-enc" className={selectClass} value={wifiData.encryption} onChange={(e) => setWifiData({ ...wifiData, encryption: e.target.value })}>
              <option value="WPA">WPA/WPA2</option>
              <option value="WEP">WEP</option>
              <option value="nopass">No password</option>
            </select>
          </Field>
        </>
      )}

      {type === 'vcard' && (
        <>
          {fieldInput('qr-vcard-first', 'First name', vcardData.firstName, (v) => setVcardData({ ...vcardData, firstName: v }))}
          {fieldInput('qr-vcard-last', 'Last name', vcardData.lastName, (v) => setVcardData({ ...vcardData, lastName: v }))}
          {fieldInput('qr-vcard-email', 'Email', vcardData.email, (v) => setVcardData({ ...vcardData, email: v }), '', 'email')}
          {fieldInput('qr-vcard-phone', 'Phone', vcardData.phone, (v) => setVcardData({ ...vcardData, phone: v }), '', 'tel')}
          {fieldInput('qr-vcard-org', 'Company', vcardData.org, (v) => setVcardData({ ...vcardData, org: v }))}
          {fieldInput('qr-vcard-title', 'Job title', vcardData.title, (v) => setVcardData({ ...vcardData, title: v }))}
          {fieldInput('qr-vcard-url', 'Website', vcardData.url, (v) => setVcardData({ ...vcardData, url: v }), '', 'text', 'md:col-span-2')}
        </>
      )}

      {(type === 'phone' || type === 'whatsapp') &&
        fieldInput(
          'qr-phone',
          'Phone number (with country code)',
          type === 'phone' ? phoneData : whatsappData.phone,
          (v) => (type === 'phone' ? setPhoneData(v) : setWhatsappData({ ...whatsappData, phone: v })),
          '+1234567890',
          'tel',
          'md:col-span-2',
        )}
      {type === 'whatsapp' &&
        fieldInput('qr-whatsapp-msg', 'Message', whatsappData.message, (v) => setWhatsappData({ ...whatsappData, message: v }), 'Hello, I found you through your QR code…', 'text', 'md:col-span-2')}
    </div>
  );

  const setGradientStop = (i: 0 | 1, color: string) => {
    const stops = options.dotsOptions.gradient.colorStops.map((s, j) => (j === i ? { ...s, color } : s));
    setOptions({
      ...options,
      dotsOptions: { ...options.dotsOptions, ...(i === 0 ? { color } : {}), gradient: { ...options.dotsOptions.gradient, colorStops: stops } },
    });
  };

  const stepContent = (
    <StepPanel step={1} title="Add content">
      <div className="grid grid-cols-4 sm:grid-cols-7 gap-2 mb-6">
        {qrTypes.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setType(t.id)}
            aria-pressed={type === t.id}
            className={cn(
              'flex flex-col items-center gap-1.5 rounded-xl px-2 py-3 text-xs font-medium transition-colors',
              type === t.id
                ? 'bg-ft-ink text-white dark:bg-white dark:text-ft-ink'
                : 'bg-ft-mist text-gray-700 hover:bg-ft-lilac dark:bg-white/5 dark:text-gray-300 dark:hover:bg-white/10',
            )}
          >
            <t.icon className="w-4 h-4" />
            {t.label}
          </button>
        ))}
      </div>
      {contentFields}
    </StepPanel>
  );

  const stepStyle = (
    <StepPanel step={2} title="Customize">
      <div className="space-y-3">
        <SubPanel title="Pattern">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {patterns.map((p) => (
              <Choice key={p.id} selected={options.dotsOptions.type === p.id} onClick={() => setOptions({ ...options, dotsOptions: { ...options.dotsOptions, type: p.id } })}>
                {p.label}
              </Choice>
            ))}
          </div>
        </SubPanel>

        <SubPanel title="Corners">
          <div className="grid grid-cols-3 gap-2">
            {cornerSquares.map((c) => (
              <Choice
                key={c.id}
                selected={options.cornersSquareOptions.type === c.id}
                onClick={() => setOptions({ ...options, cornersSquareOptions: { ...options.cornersSquareOptions, type: c.id } })}
              >
                {c.label}
              </Choice>
            ))}
          </div>
        </SubPanel>

        <SubPanel title="Colours">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <ColorField id="qr-color1" label="Pattern" value={options.dotsOptions.gradient.colorStops[0].color} onChange={(v) => setGradientStop(0, v)} />
            <ColorField id="qr-color2" label="Fade to (gradient)" value={options.dotsOptions.gradient.colorStops[1].color} onChange={(v) => setGradientStop(1, v)} />
            <ColorField
              id="qr-bg-color"
              label="Background"
              value={options.backgroundOptions.color}
              onChange={(v) => setOptions({ ...options, backgroundOptions: { ...options.backgroundOptions, color: v } })}
            />
            <ColorField
              id="qr-corner-color"
              label="Corner squares"
              value={options.cornersSquareOptions?.color || '#000000'}
              onChange={(v) => setOptions({ ...options, cornersSquareOptions: { ...options.cornersSquareOptions, color: v } })}
            />
            <Field label="Gradient angle" htmlFor="qr-gradient-rot" value={`${options.dotsOptions.gradient.rotation}°`} className="sm:col-span-2">
              <input
                id="qr-gradient-rot"
                type="range"
                min="0"
                max="360"
                value={options.dotsOptions.gradient.rotation}
                onChange={(e) =>
                  setOptions({ ...options, dotsOptions: { ...options.dotsOptions, gradient: { ...options.dotsOptions.gradient, rotation: parseInt(e.target.value) } } })
                }
                className={rangeClass}
              />
            </Field>
          </div>
        </SubPanel>

        <SubPanel title="Logo in the middle">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
            <div>
              <label className="flex h-[104px] cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-gray-300 dark:border-white/15 bg-white dark:bg-white/5 text-sm text-gray-500 transition-colors hover:border-gray-900 dark:hover:border-white">
                {options.image ? (
                  <img src={options.image} alt="Your logo" className="h-12 w-12 object-contain" />
                ) : (
                  <Upload className="w-5 h-5 text-gray-400" />
                )}
                <span>{options.image ? 'Change logo' : 'Upload, drop or paste a logo'}</span>
                <input type="file" className="hidden" accept="image/*" onChange={onImageUpload} />
              </label>
              {options.image && (
                <button type="button" onClick={() => setOptions({ ...options, image: '' })} className="mt-2 text-sm text-gray-500 hover:text-red-600 transition-colors">
                  Remove logo
                </button>
              )}
            </div>
            <div className="space-y-4">
              <Field label="Logo size" htmlFor="qr-logo-size" value={`${(options.imageOptions.imageSize * 100).toFixed(0)}%`}>
                <input
                  id="qr-logo-size"
                  type="range"
                  min="0.1"
                  max="0.5"
                  step="0.05"
                  value={options.imageOptions.imageSize}
                  onChange={(e) => setOptions({ ...options, imageOptions: { ...options.imageOptions, imageSize: parseFloat(e.target.value) } })}
                  className={rangeClass}
                />
              </Field>
              <Field label="Space around logo" htmlFor="qr-logo-margin" value={`${options.imageOptions.margin}px`}>
                <input
                  id="qr-logo-margin"
                  type="range"
                  min="0"
                  max="20"
                  value={options.imageOptions.margin}
                  onChange={(e) => setOptions({ ...options, imageOptions: { ...options.imageOptions, margin: parseInt(e.target.value) } })}
                  className={rangeClass}
                />
              </Field>
            </div>
          </div>
        </SubPanel>

        <SubPanel title="Advanced">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Outer margin" htmlFor="qr-margin" value={`${options.margin}px`}>
              <input
                id="qr-margin"
                type="range"
                min="0"
                max="100"
                value={options.margin}
                onChange={(e) => setOptions({ ...options, margin: parseInt(e.target.value) })}
                className={rangeClass}
              />
            </Field>
            <Field label="Scan safety" htmlFor="qr-error-level">
              <select
                id="qr-error-level"
                className={selectClass}
                value={options.qrOptions.errorCorrectionLevel}
                onChange={(e) => setOptions({ ...options, qrOptions: { ...options.qrOptions, errorCorrectionLevel: e.target.value as ErrorCorrectionLevel } })}
              >
                <option value="L">Low (7%)</option>
                <option value="M">Medium (15%)</option>
                <option value="Q">High (25%)</option>
                <option value="H">Highest (30%), best with a logo</option>
              </select>
            </Field>
          </div>
        </SubPanel>
      </div>
    </StepPanel>
  );

  const formats = [
    { id: 'png', label: 'PNG' },
    { id: 'svg', label: 'SVG' },
    { id: 'pdf', label: 'PDF' },
  ] as const;

  const stepResult = (
    <StepPanel icon={Download} title="Download">
      <div className="rounded-[14px] bg-ft-mist dark:bg-white/5 p-4 md:p-6 grid place-items-center">
        <div
          ref={qrRef}
          className="aspect-square w-full max-w-[280px] rounded-xl bg-white p-3 grid place-items-center overflow-hidden [&_canvas]:h-auto [&_canvas]:w-full [&_svg]:h-auto [&_svg]:w-full"
        />
      </div>

      <Field label="Format" className="mt-5">
        <div className="grid grid-cols-3 gap-2">
          {formats.map((f) => (
            <Choice key={f.id} selected={format === f.id} onClick={() => setFormat(f.id)}>
              {f.label}
            </Choice>
          ))}
        </div>
      </Field>

      <button
        type="button"
        onClick={() => download(format)}
        className="mt-5 w-full inline-flex items-center justify-center gap-2 rounded-full bg-ft-purple text-white px-6 py-3.5 text-base font-medium hover:bg-brand-700 transition-colors"
      >
        <Download className="w-4 h-4" /> Download QR code
      </button>
      <p className="mt-3 text-center text-xs text-gray-500 dark:text-gray-400">Made in your browser. Free, full size, never expires.</p>
    </StepPanel>
  );

  return (
    <div className="w-full animate-in fade-in duration-500">
      <SEOHelmet title="Premium QR Code Generator" description="Generate professional, custom-branded QR codes with logos, colors, and gradients." />
      <Workspace steps={[stepContent, stepStyle]} result={stepResult} />
    </div>
  );
}
