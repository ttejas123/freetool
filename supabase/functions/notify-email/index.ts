/*
 * Sends an email to the FreeTool team for every new row in contact_submissions (contact form, footer
 * sign-up) and tool_notifications ("Notify me"). Called by the database itself, see
 * supabase/migrations/notify_email.sql; the visitor's browser never calls it.
 *
 * Secrets (Supabase dashboard > Edge Functions > Secrets):
 *   RESEND_API_KEY   from resend.com
 *   NOTIFY_TO        where the emails go
 *   NOTIFY_SECRET    long random text, the same as in the database (see the migration)
 *   NOTIFY_FROM      optional, once the domain is verified in Resend: FreeTool <hello@freetool.shop>
 * Deploy with: supabase functions deploy notify-email --no-verify-jwt
 */

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Promise<Response>): void };

type Row = Record<string, unknown>;

const text = (v: unknown, max = 5000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
/** One line only, for the subject. */
const line = (v: unknown) => text(v, 120).replace(/[\r\n\t]+/g, ' ');
const isEmail = (v: string) => /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(v);

/** Everything a visitor typed goes through this before it is put in the HTML. */
const safe = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** "pdf-to-word" → "PDF to Word" */
const toolName = (id: string) =>
  id.split('-').map((w) => (/^(pdf|json|qr|csv|xml|svg|gif|ocr|sql|ai)$/i.test(w) ? w.toUpperCase() : w === 'to' ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');

type Mail = {
  email: string;
  subject: string;
  /** Small line on top, big words, the colour behind them. */
  kind: string;
  title: string;
  colour: string;
  message?: string;
  details: [string, string][];
  reply: string;
};

const compose = (table: unknown, row: Row): Mail | null => {
  const email = text(row.email, 254);
  if (table === 'tool_notifications') {
    const tool = toolName(line(row.tool_id));
    return { email, subject: `Notify me: ${tool}`, kind: 'Notify me', title: `Someone is waiting for ${tool}.`, colour: '#fcf0b6', details: [['Email', email], ['Tool', tool]], reply: `${tool} on FreeTool` };
  }
  if (table !== 'contact_submissions') return null;

  const name = line(`${text(row.first_name, 80)} ${text(row.last_name, 80)}`);
  const services = Array.isArray(row.services) ? row.services.map(line).filter(Boolean) : [];
  if (services.includes('newsletter'))
    return { email, subject: `New sign-up: ${name}`, kind: 'New sign-up', title: `${name} wants to hear about new tools.`, colour: '#d4fbb6', details: [['Name', name], ['Email', email]], reply: 'Welcome to FreeTool' };
  const details: [string, string][] = [['Name', name], ['Email', email], ['Phone', line(row.phone)], ['About', services.join(', ')]];
  return { email, subject: `New message from ${name}`, kind: 'New message', title: `${name} wrote to you.`, colour: '#e6dff8', message: text(row.message), details: details.filter(([, v]) => v), reply: 'Your message to FreeTool' };
};

/** For mail apps that show no HTML. */
const plain = (m: Mail) => [m.title, ...(m.message ? ['', m.message] : []), '', ...m.details.map(([k, v]) => `${k}: ${v}`)].join('\n');

/* Mail apps only understand tables and inline styles; no pictures, as many apps hide them at first. */
const FONT = "font-family:Figtree,'Helvetica Neue',Helvetica,Arial,sans-serif;";
const html = (m: Mail) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${safe(m.subject)}</title>
<style>@media (max-width:520px){.pad{padding-left:24px!important;padding-right:24px!important}.big{font-size:34px!important}}</style>
</head>
<body style="margin:0;padding:0;background:#f3f4f6;">
<div style="display:none;max-height:0;overflow:hidden;">${safe((m.message || m.email).slice(0, 120))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;"><tr><td align="center" style="padding:32px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:20px;overflow:hidden;color:#141414;${FONT}">
<tr><td class="pad" style="padding:28px 40px;font-size:15px;letter-spacing:0.32em;color:#141414;">FREETOOL</td></tr>
<tr><td class="pad" bgcolor="${m.colour}" style="padding:36px 40px 44px;background:${m.colour};">
<p style="margin:0 0 44px;font-size:15px;line-height:1.4;color:#141414;">${safe(m.kind)}</p>
<h1 class="big" style="margin:0;font-size:44px;line-height:1.08;font-weight:300;letter-spacing:-0.045em;color:#141414;word-break:break-word;">${safe(m.title)}</h1>
</td></tr>
${m.message ? `<tr><td class="pad" style="padding:36px 40px 4px;font-size:20px;line-height:1.55;font-weight:300;color:#141414;word-break:break-word;">${safe(m.message).replace(/\r?\n/g, '<br>')}</td></tr>` : ''}
<tr><td class="pad" style="padding:28px 40px 8px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:16px;line-height:1.45;">
${m.details.map(([k, v]) => `<tr><td width="84" valign="top" style="padding:13px 12px 13px 0;border-top:1px solid #e5e7eb;color:#6b7280;">${safe(k)}</td><td valign="top" style="padding:13px 0;border-top:1px solid #e5e7eb;color:#141414;word-break:break-word;">${safe(v)}</td></tr>`).join('\n')}
</table>
</td></tr>
<tr><td class="pad" style="padding:20px 40px 44px;">${
  isEmail(m.email)
    ? `<a href="mailto:${encodeURIComponent(m.email).replace('%40', '@')}?subject=${encodeURIComponent(m.reply)}" style="display:inline-block;padding:15px 30px;border-radius:99px;background:#141414;color:#ffffff;font-size:16px;font-weight:500;text-decoration:none;">Write back</a>`
    : ''
}</td></tr>
</table>
<p style="margin:22px 0 0;font-size:13px;line-height:1.5;color:#6b7280;${FONT}">Sent by the forms on freetool.shop</p>
</td></tr></table>
</body>
</html>`;

Deno.serve(async (req) => {
  const secret = Deno.env.get('NOTIFY_SECRET');
  const key = Deno.env.get('RESEND_API_KEY');
  const to = Deno.env.get('NOTIFY_TO');
  if (!secret || !key || !to) {
    console.error('notify-email: RESEND_API_KEY, NOTIFY_TO or NOTIFY_SECRET is missing');
    return new Response('Not set up', { status: 500 });
  }
  if (req.method !== 'POST' || req.headers.get('x-notify-secret') !== secret) return new Response('Not allowed', { status: 401 });

  const data = (await req.json().catch(() => null)) as { table?: unknown; record?: Row } | null;
  const mail = data?.record ? compose(data.table, data.record) : null;
  if (!mail) return new Response('Nothing to send', { status: 400 });

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      // Resend's own test address works without a domain, but only to the Resend account's own email
      from: Deno.env.get('NOTIFY_FROM') || 'FreeTool <onboarding@resend.dev>',
      to: [to],
      subject: mail.subject,
      text: plain(mail),
      html: html(mail),
      ...(isEmail(mail.email) ? { reply_to: mail.email } : {}),
    }),
  });
  if (!res.ok) {
    console.error('notify-email: Resend refused', res.status, await res.text());
    return new Response('Email not sent', { status: 502 });
  }
  return new Response('Sent');
});
