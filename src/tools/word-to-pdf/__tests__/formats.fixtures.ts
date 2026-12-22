/*
 * Test files for the other formats, written by hand the way their usual writers store them:
 * an OpenDocument text (as LibreOffice writes it), RTF (as Word and WordPad write it), HTML
 * (including the class-based styles of a Google Docs export) and Markdown with a table.
 */
import { strToU8, zipSync } from 'fflate';
import { png } from './fixtures';

const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64');
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');

export const odtFile = (): Uint8Array => {
  const ns = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"';
  const styles = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles ${ns} office:version="1.3">
 <office:font-face-decls><style:font-face style:name="Liberation Sans" svg:font-family="'Liberation Sans'"/><style:font-face style:name="Carlito" svg:font-family="Carlito"/></office:font-face-decls>
 <office:styles>
  <style:default-style style:family="paragraph"><style:text-properties style:font-name="Carlito" fo:font-size="11pt"/></style:default-style>
  <style:style style:name="Standard" style:family="paragraph"><style:paragraph-properties fo:margin-bottom="0.25cm"/></style:style>
  <style:style style:name="Heading_20_1" style:display-name="Heading 1" style:family="paragraph" style:parent-style-name="Standard" style:default-outline-level="1"><style:text-properties fo:font-size="18pt" fo:font-weight="bold" fo:color="#1f3864"/></style:style>
  <style:style style:name="Emphasis" style:family="text"><style:text-properties fo:font-style="italic"/></style:style>
 </office:styles>
 <office:automatic-styles>
  <style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="21.59cm" fo:page-height="27.94cm" fo:margin-top="2cm" fo:margin-bottom="2cm" fo:margin-left="2.5cm" fo:margin-right="2.5cm"/><style:header-style><style:header-footer-properties fo:min-height="0.5cm" fo:margin-bottom="0.25cm"/></style:header-style><style:footer-style><style:header-footer-properties fo:min-height="0.5cm" fo:margin-top="0.25cm"/></style:footer-style></style:page-layout>
  <style:page-layout style:name="pm2"><style:page-layout-properties fo:page-width="29.7cm" fo:page-height="21cm" style:print-orientation="landscape" fo:margin-top="1.5cm" fo:margin-bottom="1.5cm" fo:margin-left="1.5cm" fo:margin-right="1.5cm"/></style:page-layout>
  <style:style style:name="MP1" style:family="paragraph"><style:paragraph-properties fo:text-align="center"/></style:style>
 </office:automatic-styles>
 <office:master-styles>
  <style:master-page style:name="Standard" style:page-layout-name="pm1">
   <style:header><text:p text:style-name="MP1">ODT running head</text:p></style:header>
   <style:footer><text:p text:style-name="MP1">Page <text:page-number>1</text:page-number> of <text:page-count>2</text:page-count></text:p></style:footer>
  </style:master-page>
  <style:master-page style:name="Landscape" style:page-layout-name="pm2"/>
 </office:master-styles>
</office:document-styles>`;
  const content = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content ${ns} office:version="1.3">
 <office:automatic-styles>
  <style:style style:name="P1" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:text-align="justify"/></style:style>
  <style:style style:name="P2" style:family="paragraph" style:parent-style-name="Standard" style:master-page-name="Landscape"/>
  <style:style style:name="T1" style:family="text"><style:text-properties fo:font-weight="bold" fo:color="#c00000"/></style:style>
  <style:style style:name="T2" style:family="text"><style:text-properties style:text-position="super 58%"/></style:style>
  <style:style style:name="Table1" style:family="table"><style:table-properties style:width="16cm" table:align="left"/></style:style>
  <style:style style:name="Table1.A" style:family="table-column"><style:table-column-properties style:column-width="4cm"/></style:style>
  <style:style style:name="Table1.B" style:family="table-column"><style:table-column-properties style:column-width="6cm"/></style:style>
  <style:style style:name="Table1.A1" style:family="table-cell"><style:table-cell-properties fo:background-color="#d9e2f3" fo:padding="0.1cm" fo:border="0.5pt solid #000000"/></style:style>
  <style:style style:name="Table1.A2" style:family="table-cell"><style:table-cell-properties fo:padding="0.1cm" fo:border="0.5pt solid #000000"/></style:style>
  <text:list-style style:name="L1"><text:list-level-style-number text:level="1" style:num-suffix="." style:num-format="1"><style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment fo:margin-left="1.27cm" fo:text-indent="-0.635cm"/></style:list-level-properties></text:list-level-style-number><text:list-level-style-bullet text:level="2" text:bullet-char="◦"><style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment fo:margin-left="1.905cm" fo:text-indent="-0.635cm"/></style:list-level-properties></text:list-level-style-bullet></text:list-style>
 </office:automatic-styles>
 <office:body><office:text>
  <text:h text:style-name="Heading_20_1" text:outline-level="1"><text:bookmark text:name="start"/>ODT heading</text:h>
  <text:p text:style-name="P1">Normal, <text:span text:style-name="T1">bold red</text:span>, <text:span text:style-name="Emphasis">italic</text:span>,  spaced<text:s text:c="3"/>out, a <text:a xlink:href="https://example.org/odt">web link</text:a> and a note<text:note text:id="ftn1" text:note-class="footnote"><text:note-citation>1</text:note-citation><text:note-body><text:p>ODT footnote text.</text:p></text:note-body></text:note>.</text:p>
  <text:p text:style-name="Standard">x<text:span text:style-name="T2">2</text:span><text:tab/>after tab<text:line-break/>next line</text:p>
  <text:list text:style-name="L1">
   <text:list-item><text:p>First item</text:p></text:list-item>
   <text:list-item><text:p>Second item</text:p><text:list><text:list-item><text:p>Nested bullet</text:p></text:list-item></text:list></text:list-item>
   <text:list-item><text:p>Third item</text:p></text:list-item>
  </text:list>
  <text:p>Ελληνικά and עברית and हिन्दी</text:p>
  <text:p><draw:frame draw:name="Pic" svg:width="3cm" svg:height="1.5cm" text:anchor-type="as-char"><draw:image xlink:href="Pictures/pic.png"/><svg:desc>A blue box</svg:desc></draw:frame></text:p>
  <table:table table:name="Table1" table:style-name="Table1">
   <table:table-column table:style-name="Table1.A"/><table:table-column table:style-name="Table1.B" table:number-columns-repeated="2"/>
   <table:table-header-rows><table:table-row><table:table-cell table:style-name="Table1.A1"><text:p>Name</text:p></table:table-cell><table:table-cell table:style-name="Table1.A1" table:number-columns-spanned="2"><text:p>Both values</text:p></table:table-cell><table:covered-table-cell/></table:table-row></table:table-header-rows>
   <table:table-row><table:table-cell table:style-name="Table1.A2" table:number-rows-spanned="2"><text:p>Tall</text:p></table:table-cell><table:table-cell table:style-name="Table1.A2"><text:p>a1</text:p></table:table-cell><table:table-cell table:style-name="Table1.A2"><text:p>b1</text:p></table:table-cell></table:table-row>
   <table:table-row><table:covered-table-cell/><table:table-cell table:style-name="Table1.A2"><text:p>a2</text:p></table:table-cell><table:table-cell table:style-name="Table1.A2"><text:p>b2</text:p></table:table-cell></table:table-row>
  </table:table>
  <text:p>See <text:bookmark-ref text:reference-format="page" text:ref-name="start">1</text:bookmark-ref>.</text:p>
  <text:p text:style-name="P2">Landscape part</text:p>
 </office:text></office:body>
</office:document-content>`;
  const meta = `<?xml version="1.0" encoding="UTF-8"?><office:document-meta ${ns}><office:meta><dc:title>ODT Fixture</dc:title><dc:creator>Odt Author</dc:creator><meta:keyword>alpha</meta:keyword><meta:keyword>beta</meta:keyword></office:meta></office:document-meta>`;
  return zipSync(
    {
      mimetype: [strToU8('application/vnd.oasis.opendocument.text'), { level: 0 }],
      'content.xml': strToU8(content),
      'styles.xml': strToU8(styles),
      'meta.xml': strToU8(meta),
      'Pictures/pic.png': png(60, 30),
      'META-INF/manifest.xml': strToU8('<?xml version="1.0"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>'),
    },
    {},
  );
};

/** RTF as Word writes it: font and colour tables, styles, \listtext markers, a table, a PNG, fields and a footnote. */
export const rtfFile = (): string => String.raw`{\rtf1\ansi\ansicpg1252\deff0{\fonttbl{\f0\froman\fcharset0 Times New Roman;}{\f1\fswiss\fcharset0 Arial;}{\f2\fnil\fcharset2 Symbol;}{\f3\froman\fcharset204 Times New Roman Cyr;}}
{\colortbl;\red0\green0\blue0;\red192\green0\blue0;\red217\green226\blue243;}
{\stylesheet{\s0 Normal;}{\s1\outlinelevel0\b\fs32 heading 1;}{\*\cs10 Default Paragraph Font;}}
{\info{\title RTF Fixture}{\author Rtf Author}{\keywords one two}}
\paperw11906\paperh16838\margl1440\margr1440\margt1440\margb1440
{\header\pard\qc\f1\fs18 RTF running head\par}
{\footer\pard\qc\f1\fs18 Page {\field{\*\fldinst PAGE}{\fldrslt 1}} of {\field{\*\fldinst NUMPAGES}{\fldrslt 1}}\par}
\pard\s1\sb240\sa120\keepn{\*\bkmkstart top}{\*\bkmkend top}\b\fs32 RTF heading\b0\fs24\par
\pard\sa120\qj Plain, {\b bold}, {\i italic}, {\ul underlined}, {\cf2 red}, caf\'e9, \u8364?uro, {\f3 \'cf\'f0\'e8\'e2\'e5\'f2}, a {\field{\*\fldinst HYPERLINK "https://example.net/rtf"}{\fldrslt {\ul\cf2 web link}}} and a note{\super\chftn}{\footnote\pard\plain\fs20{\super\chftn} RTF footnote text.}.\par
\pard\fi-360\li720\sa60{\listtext\pard\plain\f2\fs24 \'b7\tab}First bullet\par
{\listtext\pard\plain\f2\fs24 \'b7\tab}Second bullet\par
\pard\fi-360\li720\sa60{\listtext\pard\plain 1.\tab}Numbered one\par
{\listtext\pard\plain 2.\tab}Numbered two\par
\pard\sa120 Line one\line Line two\tab tabbed\par
\trowd\trhdr\trgaph108\clcbpat3\clbrdrt\brdrs\brdrw10\clbrdrb\brdrs\brdrw10\clbrdrl\brdrs\brdrw10\clbrdrr\brdrs\brdrw10\cellx3000\clcbpat3\clmgf\clbrdrt\brdrs\brdrw10\cellx6000\clmrg\cellx9000
\pard\intbl\b Head A\b0\cell\pard\intbl\b Head BC\b0\cell\pard\intbl\cell\row
\trowd\trgaph108\clvmgf\clbrdrt\brdrs\brdrw10\cellx3000\clbrdrt\brdrs\brdrw10\cellx6000\clbrdrt\brdrs\brdrw10\cellx9000
\pard\intbl Tall\cell\pard\intbl r1b\cell\pard\intbl r1c\cell\row
\trowd\trgaph108\clvmrg\cellx3000\cellx6000\cellx9000
\pard\intbl\cell\pard\intbl r2b\cell\pard\intbl r2c\cell\row
\pard\sa120 After the table, page {\field{\*\fldinst PAGEREF top \\h}{\fldrslt 1}}.\par
{\pict\pngblip\picw60\pich30\picwgoal1800\pichgoal900 ${hex(png(60, 30))}}\par
\page\pard Second page text.\par
}`;

/** HTML with a style sheet (Google Docs exports use classes), lists, a table with spans, a data: picture and a web picture. */
export const htmlFile = (): string => `<!doctype html>
<html><head><meta charset="utf-8"><title>HTML Fixture</title><meta name="author" content="Html Author">
<style>
 @page { size: A5 landscape; margin: 1.5cm }
 .c1 { font-weight: 700; color: #c00000 }
 .c2 { font-style: italic }
 p.lead { font-size: 14pt; text-align: center }
 div.box p { color: green }
 .brk { page-break-before: always }
</style></head>
<body style="font-family: Georgia, serif; font-size: 11pt">
 <h1 id="top">HTML heading</h1>
 <p class="lead">Lead paragraph</p>
 <p>Plain, <span class="c1">bold red</span>, <span class="c2">italic</span>, <b>b</b>, <i>i</i>, <u>u</u>, <s>s</s>, H<sub>2</sub>O, x<sup>2</sup>,
   a <a href="https://example.com/html">web link</a> and a <a href="#top">link to the top</a>.</p>
 <ul><li>Bullet one</li><li>Bullet two<ul><li>Nested</li></ul></li></ul>
 <ol start="3" type="a"><li>Letter c</li><li>Letter d</li></ol>
 <pre>  code   kept
	tabbed</pre>
 <blockquote>Quoted text</blockquote>
 <table border="1"><thead><tr><th>Name</th><th colspan="2">Values</th></tr></thead>
  <tbody><tr><td rowspan="2">Tall</td><td>a1</td><td>b1</td></tr><tr><td>a2</td><td>b2</td></tr></tbody></table>
 <p dir="rtl">مرحبا بالعالم</p>
 <p><img src="data:image/png;base64,${b64(png(40, 20))}" width="80" alt="red box"><img src="https://example.com/remote.png"></p>
 <p>Line one<br>Line two</p>
 <hr>
 <script>document.write('never run')</script>
 <p class="brk">On a new page</p>
</body></html>`;

export const mdFile = (): string => `# Markdown heading

Some **bold**, *italic*, ~~struck~~ and \`code\` text with a [link](https://example.com/md).

- One
- Two
  - Nested two

1. First
2. Second

| Name | Value |
| ---- | ----: |
| Alpha | 1 |
| Beta | 2 |

> A quote

\`\`\`
fenced   code
\`\`\`

## Second heading

<script>alert('never run')</script>
Last line.
`;
