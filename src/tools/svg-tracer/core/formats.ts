/*
 * File checks before anything is decoded. The shared implementation lives in src/lib/image/formats.ts;
 * this module fixes the SVG Tracer's own limits and accepted formats.
 */
import { checkFile as check, type FileCheck, type ImageFormat } from '../../../lib/image/formats';

export { FORMAT_LABEL, MAX_FILE_BYTES, MAX_PIXELS, headerSize, sniffFormat } from '../../../lib/image/formats';
export type { FileCheck, ImageFormat };

/** The working copy is scaled down to this longest side; tracing never needs more. */
export const WORK_MAX_SIDE = 4096;

const ALLOW: ImageFormat[] = ['png', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'tiff', 'svg'];

export const ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,image/bmp,image/avif,image/tiff,image/svg+xml,.png,.jpg,.jpeg,.gif,.webp,.bmp,.avif,.tif,.tiff,.svg';

export const checkFile = (b: Uint8Array, bytes: number): FileCheck => check(b, bytes, { allow: ALLOW });
