/* File types the converter reads, for the file picker and labels (no dependencies). */
import type { SourceFormat } from './model';

/** File types the page accepts, for the file picker. */
export const ACCEPT = '.docx,.docm,.dotx,.odt,.rtf,.html,.htm,.xhtml,.md,.markdown,.txt';

export const FORMAT_NAMES: Record<SourceFormat, string> = { docx: 'Word', odt: 'OpenDocument', rtf: 'Rich Text', html: 'Web page', md: 'Markdown', txt: 'Plain text' };
