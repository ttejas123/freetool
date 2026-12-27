// Minimal types for the compression studio's untyped codecs.
declare module 'lz4js' {
  export function compress(src: Uint8Array | number[], maxSize?: number): Uint8Array;
  export function decompress(src: Uint8Array | number[], maxSize?: number): Uint8Array;
  export function decompressBound(src: Uint8Array): number;
  export function compressBound(n: number): number;
}
declare module 'snappyjs' {
  export function compress<T extends Uint8Array | ArrayBuffer>(input: T): T;
  export function uncompress<T extends Uint8Array | ArrayBuffer>(input: T, maxLength?: number): T;
}
declare module 'csso' {
  export function minify(css: string, options?: { restructure?: boolean; comments?: boolean | 'exclamation' | 'first-exclamation' }): { css: string };
}
