/*
 * Base64 helpers that work on bytes, so text in any language, images and other files all round-trip.
 */

export type Variant = 'standard' | 'url' | 'mime';

const CHUNK = 0x8000;

export const bytesToBase64 = (bytes: Uint8Array, variant: Variant = 'standard') => {
  let bin = '';
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  let b64 = btoa(bin);
  if (variant === 'url') b64 = b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  if (variant === 'mime') b64 = b64.replace(/.{1,76}/g, '$&\r\n').trimEnd();
  return b64;
};

export const textToBase64 = (text: string, variant: Variant = 'standard') => bytesToBase64(new TextEncoder().encode(text), variant);

/** Removes a data URL head, spaces and line breaks, and turns URL-safe letters back into standard ones. */
export const cleanBase64 = (s: string) => {
  let t = s.trim().replace(/^data:[^,]*;base64,/i, '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = t.length % 4;
  if (pad === 2) t += '==';
  else if (pad === 3) t += '=';
  return t;
};

export const base64ToBytes = (s: string) => {
  const bin = atob(cleanBase64(s));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

export const looksLikeBase64 = (s: string) => {
  const t = s.trim();
  if (/^data:[^,]*;base64,/i.test(t)) return true;
  const c = t.replace(/\s+/g, '');
  if (c.length < 8 || /[^A-Za-z0-9+/_=-]/.test(c)) return false;
  if (/=/.test(c.replace(/=+$/, ''))) return false;
  try {
    base64ToBytes(c);
    return c.length % 4 !== 1;
  } catch {
    return false;
  }
};

/** File type from the first bytes. */
export const sniff = (b: Uint8Array): { mime: string; ext: string; label: string } | null => {
  const hex = Array.from(b.subarray(0, 12), (x) => x.toString(16).padStart(2, '0')).join('');
  if (hex.startsWith('89504e47')) return { mime: 'image/png', ext: 'png', label: 'PNG image' };
  if (hex.startsWith('ffd8ff')) return { mime: 'image/jpeg', ext: 'jpg', label: 'JPEG image' };
  if (hex.startsWith('47494638')) return { mime: 'image/gif', ext: 'gif', label: 'GIF image' };
  if (hex.startsWith('52494646') && hex.slice(16, 24) === '57454250') return { mime: 'image/webp', ext: 'webp', label: 'WebP image' };
  if (hex.startsWith('25504446')) return { mime: 'application/pdf', ext: 'pdf', label: 'PDF document' };
  if (hex.startsWith('504b0304')) return { mime: 'application/zip', ext: 'zip', label: 'ZIP file' };
  if (hex.startsWith('1f8b')) return { mime: 'application/gzip', ext: 'gz', label: 'GZIP file' };
  if (hex.startsWith('494433') || hex.startsWith('fffb')) return { mime: 'audio/mpeg', ext: 'mp3', label: 'MP3 audio' };
  if (hex.slice(8, 16) === '66747970') return { mime: 'video/mp4', ext: 'mp4', label: 'MP4 video' };
  const head = new TextDecoder().decode(b.subarray(0, 200)).trimStart();
  if (/^<svg|^<\?xml[\s\S]*<svg/i.test(head)) return { mime: 'image/svg+xml', ext: 'svg', label: 'SVG image' };
  return null;
};

/** Bytes as text if they are valid UTF-8, otherwise null. */
export const asText = (b: Uint8Array) => {
  try {
    const t = new TextDecoder('utf-8', { fatal: true }).decode(b);
    // lots of control characters means it is a binary file
    let ctrl = 0;
    for (let i = 0; i < t.length; i++) {
      const c = t.charCodeAt(i);
      if (c < 9 || (c > 13 && c < 32)) ctrl++;
    }
    return ctrl > t.length * 0.05 ? null : t;
  } catch {
    return null;
  }
};

export const prettyJson = (t: string) => {
  try {
    return JSON.stringify(JSON.parse(t), null, 2);
  } catch {
    return null;
  }
};

export type Jwt = { header: Record<string, unknown>; payload: Record<string, unknown>; signature: string; expires?: Date; issued?: Date; expired?: boolean };

export const parseJwt = (s: string): Jwt | null => {
  const parts = s.trim().split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1]) return null;
  try {
    const header = JSON.parse(new TextDecoder().decode(base64ToBytes(parts[0])));
    const payload = JSON.parse(new TextDecoder().decode(base64ToBytes(parts[1])));
    if (typeof header !== 'object' || !header.alg) return null;
    const expires = typeof payload.exp === 'number' ? new Date(payload.exp * 1000) : undefined;
    const issued = typeof payload.iat === 'number' ? new Date(payload.iat * 1000) : undefined;
    return { header, payload, signature: parts[2], expires, issued, expired: expires ? expires.getTime() < Date.now() : undefined };
  } catch {
    return null;
  }
};

export const formatBytes = (n: number) => {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
};
