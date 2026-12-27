/*
 * Password protection: the PDF standard security handler, revision 6 (AES-256, ISO 32000-2
 * §7.6.4), written with WebCrypto. Readers that support it include Adobe Acrobat/Reader X and
 * later, Chrome, Firefox (pdf.js), Edge, macOS Preview and most current apps.
 *
 * Every string and stream in the document is encrypted with the file key (AES-256-CBC, random IV,
 * PKCS#5 padding); the key itself is wrapped for the open password (U/UE) and the owner password
 * (O/OE). Call after everything else is drawn and before saving without object streams.
 */
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFStream, PDFString, type PDFObject } from 'pdf-lib';

const subtle = () => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('This browser cannot encrypt files (Web Crypto is not available).');
  return s;
};
const rand = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));
const cat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
/** Copies into a fresh ArrayBuffer-backed array, as Web Crypto's types want. */
const buf = (b: Uint8Array) => new Uint8Array(b) as Uint8Array<ArrayBuffer>;

const aesCbc = async (key: Uint8Array, iv: Uint8Array, data: Uint8Array) => {
  const k = await subtle().importKey('raw', buf(key), { name: 'AES-CBC' }, false, ['encrypt']);
  return new Uint8Array(await subtle().encrypt({ name: 'AES-CBC', iv: buf(iv) }, k, buf(data)));
};
/** AES-CBC without padding: Web Crypto always pads, and the padding is one whole block at the end. */
const aesCbcNoPad = async (key: Uint8Array, iv: Uint8Array, data: Uint8Array) => (await aesCbc(key, iv, data)).subarray(0, data.length);

/** Algorithm 2.B: the hash used by revision 6 for passwords. */
export const hash2B = async (password: Uint8Array, salt: Uint8Array, udata: Uint8Array): Promise<Uint8Array> => {
  let K = new Uint8Array(await subtle().digest('SHA-256', buf(cat(password, salt, udata))));
  let E = new Uint8Array(0);
  for (let i = 0; i < 64 || E[E.length - 1] > i - 32; i++) {
    const one = cat(password, K, udata);
    const K1 = new Uint8Array(one.length * 64);
    for (let j = 0; j < 64; j++) K1.set(one, j * one.length);
    E = await aesCbcNoPad(K.subarray(0, 16), K.subarray(16, 32), K1);
    // the first 16 bytes as a big number, mod 3 (256 ≡ 1 mod 3, so the byte sum works)
    let sum = 0;
    for (let j = 0; j < 16; j++) sum += E[j];
    const alg = ['SHA-256', 'SHA-384', 'SHA-512'][sum % 3];
    K = new Uint8Array(await subtle().digest(alg, buf(E)));
  }
  return K.subarray(0, 32);
};

/** Passwords are UTF-8, at most 127 bytes (the standard also asks for SASLprep; plain text is unchanged by it). */
const pwBytes = (s: string) => new TextEncoder().encode(s.normalize('NFKC')).subarray(0, 127);

export interface Permissions {
  print: boolean;
  copy: boolean;
  edit: boolean;
}

/** The /P value: bits 1–2 and 7–8 as the standard requires, 13–32 set, then the allowed actions. */
export const permissionBits = (p: Permissions) => {
  let v = 0xfffff0c0 | 0;
  if (p.print) v |= (1 << 2) | (1 << 11); // print, print in high quality
  if (p.edit) v |= (1 << 3) | (1 << 5) | (1 << 8) | (1 << 10); // modify, annotate, fill forms, assemble
  if (p.copy) v |= 1 << 4; // copy text and images
  v |= 1 << 9; // always allow extraction for accessibility (screen readers)
  return v | 0;
};

/** Encrypts the document in place and sets /Encrypt and /ID. */
export const encryptDocument = async (doc: PDFDocument, open: string, owner: string, perms: Permissions) => {
  const ctx = doc.context;
  const fileKey = rand(32);
  const user = pwBytes(open);
  // an owner password must exist; a random one means nobody can lift the restrictions later
  const own = pwBytes(owner || hex(rand(24)));

  const uVal = rand(8);
  const uKey = rand(8);
  const U = cat(await hash2B(user, uVal, new Uint8Array(0)), uVal, uKey);
  const UE = await aesCbcNoPad(await hash2B(user, uKey, new Uint8Array(0)), new Uint8Array(16), fileKey);
  const oVal = rand(8);
  const oKey = rand(8);
  const O = cat(await hash2B(own, oVal, U), oVal, oKey);
  const OE = await aesCbcNoPad(await hash2B(own, oKey, U), new Uint8Array(16), fileKey);
  const P = permissionBits(perms);
  const permsPlain = new Uint8Array(16);
  new DataView(permsPlain.buffer).setInt32(0, P, true);
  permsPlain.set([0xff, 0xff, 0xff, 0xff], 4);
  permsPlain.set([0x54, 0x61, 0x64, 0x62], 8); // "Tadb": encrypt metadata = true
  permsPlain.set(rand(4), 12);
  const Perms = await aesCbcNoPad(fileKey, new Uint8Array(16), permsPlain);

  const enc = async (data: Uint8Array) => {
    const iv = rand(16);
    return cat(iv, await aesCbc(fileKey, iv, data));
  };
  const visit = async (o: PDFObject): Promise<PDFObject> => {
    if (o instanceof PDFString || o instanceof PDFHexString) return PDFHexString.of(hex(await enc(o.asBytes())));
    if (o instanceof PDFArray) {
      for (let i = 0; i < o.size(); i++) o.set(i, await visit(o.get(i)));
      return o;
    }
    if (o instanceof PDFDict) {
      for (const [k, v] of o.entries()) o.set(k, await visit(v));
      return o;
    }
    return o;
  };
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (obj instanceof PDFStream) {
      const type = obj.dict.get(PDFName.of('Type'));
      if (type === PDFName.of('XRef')) continue;
      const data = obj.getContents();
      const dict = obj.dict;
      await visit(dict);
      ctx.assign(ref, PDFRawStream.of(dict, await enc(data)));
    } else await visit(obj);
  }

  const cf = ctx.obj({ StdCF: { AuthEvent: 'DocOpen', CFM: 'AESV3', Length: 32 } });
  const dict = ctx.obj({
    Filter: 'Standard',
    V: 5,
    R: 6,
    Length: 256,
    CF: cf,
    StmF: 'StdCF',
    StrF: 'StdCF',
    P: PDFNumber.of(P),
    EncryptMetadata: true,
  });
  dict.set(PDFName.of('O'), PDFHexString.of(hex(O)));
  dict.set(PDFName.of('U'), PDFHexString.of(hex(U)));
  dict.set(PDFName.of('OE'), PDFHexString.of(hex(OE)));
  dict.set(PDFName.of('UE'), PDFHexString.of(hex(UE)));
  dict.set(PDFName.of('Perms'), PDFHexString.of(hex(Perms)));
  ctx.trailerInfo.Encrypt = ctx.register(dict);
  const id = PDFHexString.of(hex(rand(16)));
  ctx.trailerInfo.ID = ctx.obj([id, id]);
};
