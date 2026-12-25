import { lazy } from 'react';
import { 
  FileJson, 
  Key, 
  Type, 
  Hash, 
  QrCode, 
  Clock, 
  Ruler, 
  Activity, 
  Palette, 
  Database,
  FileText,
  Link2,
  ImagePlay,
  Files,
  FileDown,
  FileDiff,
  Minimize2,
  BarChart2,
  Workflow,
  ScanLine,
  Wand2,
  Grid3x3,
  Shapes,
  Sparkles,
  Eraser,
  UploadCloud, 
  FileCode, 
  Terminal, 
  Code2,
  ScanText,
  Mic,
  Film,
  ListTree,
  GitCompare,
  ShieldCheck,
  Search,
  ArrowLeftRight,
  Braces,
  FileCode2,
  Quote,
  Binary
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type IOType = 'text' | 'json' | 'csv' | 'url' | 'image' | 'number' | 'pdf' | 'word' | 'excel' | 'parquet' | 'any';

export interface RegistryTool {
  id: string;
  name: string;
  description: string;
  path: string;
  category: string;
  tags: string[];
  inputType: IOType[];
  outputType: IOType[];
  icon: LucideIcon;
  type: 'light' | 'heavy';
  component: React.ComponentType<any> | React.LazyExoticComponent<any>;
  faq?: { question: string; answer: string }[];
  faqIcon?: LucideIcon;
  longDescription?: string;
  fullScreen?: boolean;
  // Whether this tool actually reads useToolStore's currentInput hand-off on
  // mount (see ToolChainer). Most tools match inputType/outputType but don't
  // wire up the hand-off, so leaving this unset keeps them out of "Use Output In...".
  acceptsHandoff?: boolean;
}

export const toolRegistry: RegistryTool[] = [
  {
    id: 'color-palette',
    name: 'Color Palette & Image Extractor',
    description: 'Make colour palettes from 16 styles, a colour or your photos. Edit them in any colour space, build shades and design tokens, check contrast, recolour pictures with your palette, and export to CSS, Tailwind, Figma, Swift, Flutter and more.',
    path: 'color-palette',
    category: 'Design',
    tags: ['color', 'palette', 'design', 'ui', 'hex', 'rgb', 'hsl', 'oklch', 'lab', 'display p3', 'cmyk', 'contrast', 'accessibility', 'color picker', 'eyedropper', 'color picker from image', 'image color extractor', 'generate palette', 'pastel', 'dark mode palette', 'recolor image', 'palette transfer', 'gradient map', 'design tokens', 'tailwind colors'],
    inputType: ['image'],
    outputType: ['text'],
    icon: Palette,
    type: 'light',
    component: lazy(()=> import('./color-palette')),
    faqIcon: Palette,
    faq: [
      { question: "How do I check for accessibility?", answer: "Pick a colour: the right panel shows its WCAG contrast on white, on black and with white text, with AA and AAA badges. Contrast is one part of accessibility, so also check sizes, focus states and meaning beyond colour." },
      { question: "Can I use my palette in Figma or code?", answer: "Yes. Export tab: CSS, SCSS, JS, TS, JSON, design tokens (DTCG), Tokens Studio for Figma, Tailwind 3 and 4, Flutter, Android, SwiftUI, SVG, GIMP and Adobe ASE, plus a PNG card and a PDF sheet. Open in another tool sends it to Image Filter, Pixel Art, SVG Tracer, Background Remover, Pattern Generator, Geo Art, Data Visualizer or Pipeline Builder." },
      { question: "Can I recolour a photo with my palette?", answer: "Yes, in the Recolour tab: Blend in keeps shading and texture, Palette only uses just your colours (with optional dithering), and Gradient maps dark to light through the palette. Set the intensity and limit it to the subject, the background or a box. It all runs in your browser." },
      { question: "How do I keep a colour I like?", answer: "Press the lock on it (or L). Generating changes the other colours and leaves locked ones in place." },
      { question: "Can I get the same palette again?", answer: "Yes. Each palette comes from a seed. The same seed, style and number of colours always give the same palette." },
      { question: "How are colours taken from a photo?", answer: "In your browser, the picture is grouped into similar colours in the OKLab colour space, and each colour shows the real share of pixels it covers. You can pick one area, skip transparent pixels or the background, and choose vibrant, muted, light or dark colours. Pictures are never uploaded." },
      { question: "Why do some colours say Display P3?", answer: "They are more vivid than ordinary sRGB screens can show. Newer phones and laptops show them fully; other screens show the closest sRGB colour. Use Map into sRGB to get a colour every screen shows the same." }
    ]
  },
  {
    id: 'pipeline-builder',
    name: 'Pipeline Builder',
    description: 'Visually connect tools to form a powerful data processing pipeline.',
    path: 'pipeline-builder',
    category: 'Developer',
    tags: ['pipeline', 'workflow', 'chain', 'automation', 'data flow', 'tool connector'],
    inputType: ['any'],
    outputType: ['any'],
    icon: Workflow,
    type: 'heavy',
    component: lazy(() => import('../features/pipeline')),
  },
  {
    id: 'json-formatter',
    name: 'JSON Formatter',
    description: 'Format, validate and repair JSON in a full-screen editor. Browse it as a tree, table or graph, query it, compare it, make a schema or code from it, and convert it to YAML, XML, CSV and more.',
    path: 'json-formatter',
    category: 'Data',
    tags: ['json', 'format', 'dev', 'data', 'pretty print', 'validator', 'minify', 'beautify', 'json5', 'jsonc', 'json lines', 'ndjson', 'repair json', 'json editor'],
    inputType: ['json', 'text'],
    outputType: ['json', 'text'],
    acceptsHandoff: true,
    icon: FileJson,
    type: 'light',
    component: lazy(() => import('./json-studio/routes').then((m) => ({ default: m.JsonFormatterRoute }))),
    faqIcon: FileJson,
    faq: [
      { question: "Is my JSON sent to a server?", answer: "No. Parsing, formatting, queries, conversions and code generation all run in your browser. Only the optional Share button uploads a copy, after asking you." },
      { question: "Can it handle large files?", answer: "Yes. The work happens in a background worker, so typing stays smooth, and the tree and table only draw the rows you can see. A long job can be stopped with the Stop button." },
      { question: "What happens if my JSON is invalid?", answer: "The line and column are underlined with a plain-English reason, like “Keys need double quotes”. Repair fixes common slips (trailing commas, single quotes, comments, Python’s True and None, missing brackets) and lists every fix before you accept it." },
      { question: "Are big numbers and duplicate keys safe?", answer: "Yes. Integers past 2^53 and long decimals keep every digit, and duplicate keys are flagged with their line instead of silently dropped." },
      { question: "Does it read JSON5, comments and JSON Lines?", answer: "Yes. Auto mode tells JSON, JSON with comments, JSON5 and JSON Lines apart, and can turn any of them into strict JSON." }
    ]
  },
  {
    id: 'json-viewer',
    name: 'JSON Viewer',
    description: 'Open a JSON file as an interactive tree, a sortable table or a graph you can export as SVG or PNG. Edit values in place, search, and copy any path.',
    path: 'json-viewer',
    category: 'Data',
    tags: ['json viewer', 'json tree', 'json table', 'json graph', 'json editor', 'visualize json', 'json path'],
    inputType: ['json', 'text'],
    outputType: ['json'],
    icon: ListTree,
    type: 'light',
    component: lazy(() => import('./json-studio/routes').then((m) => ({ default: m.JsonViewerRoute }))),
    faqIcon: ListTree,
    faq: [
      { question: "Can I edit in the tree?", answer: "Yes. Double-click a key or value to edit it. The ⋯ menu adds, duplicates, deletes and reorders items and changes types; Ctrl+Z undoes any change." },
      { question: "How do I copy a path?", answer: "Open a node’s ⋯ menu and copy its JSON Pointer, JSONPath or JavaScript path." },
      { question: "Can I export the graph?", answer: "Yes, as SVG or PNG. Very large documents are cut at 600 cards; the view says so, and you can fold branches or lower the depth." }
    ]
  },
  {
    id: 'json-compare',
    name: 'JSON Compare',
    description: 'Compare two JSON documents by structure, not by text: added, removed and changed values and type changes, lists matched by position, key or in any order. Make and apply JSON Patch and Merge Patch.',
    path: 'json-compare',
    category: 'Data',
    tags: ['json diff', 'compare json', 'json patch', 'merge patch', 'rfc 6902', 'rfc 7386', 'structural diff'],
    inputType: ['json', 'text'],
    outputType: ['json'],
    icon: GitCompare,
    type: 'light',
    component: lazy(() => import('./json-studio/routes').then((m) => ({ default: m.JsonCompareRoute }))),
    faqIcon: GitCompare,
    faq: [
      { question: "How is this different from a text diff?", answer: "It compares the data: key order and formatting do not count, 1.0 equals 1, and list items can be matched by an id field or regardless of order. A line-by-line view is there too." },
      { question: "Can I ignore some fields?", answer: "Yes. List paths such as /meta/updatedAt or items[*].id or **.timestamp to skip them." },
      { question: "What is a JSON Patch?", answer: "A list of operations (RFC 6902) that turns one document into the other. A Merge Patch (RFC 7386) is a partial document that is merged in. Both can be made from the two documents and applied to the editor." }
    ]
  },
  {
    id: 'json-schema',
    name: 'JSON Schema Tool',
    description: 'Create a JSON Schema from an example, validate JSON against a schema (drafts 4 to 2020-12), make sample data that follows it, and find breaking changes between two schema versions.',
    path: 'json-schema',
    category: 'Data',
    tags: ['json schema', 'schema generator', 'schema validator', 'json validator', 'sample data', 'breaking changes', 'draft 2020-12'],
    inputType: ['json', 'text'],
    outputType: ['json'],
    icon: ShieldCheck,
    type: 'light',
    component: lazy(() => import('./json-studio/routes').then((m) => ({ default: m.JsonSchemaRoute }))),
    faqIcon: ShieldCheck,
    faq: [
      { question: "Which drafts are supported?", answer: "Drafts 4, 6, 7, 2019-09 and 2020-12, chosen from the schema’s $schema or set by you." },
      { question: "Are remote $ref links loaded?", answer: "No. Only references inside the schema ($defs, #/…) are followed, so nothing is fetched from the web." },
      { question: "Where do realistic sample values come from?", answer: "From the Random Data Generator’s makers: names, e-mails, cities and prices, chosen by field name and format. Each sample is checked against the schema." }
    ]
  },
  {
    id: 'json-query',
    name: 'JSON Query',
    description: 'Query JSON with JSONPath, JSON Pointer, JMESPath, JSONata or SQL. See matches with their paths, keep a history, save queries and export results as JSON or CSV.',
    path: 'json-query',
    category: 'Data',
    tags: ['jsonpath', 'jmespath', 'jsonata', 'json pointer', 'json sql', 'query json', 'filter json', 'extract json'],
    inputType: ['json', 'text'],
    outputType: ['json'],
    icon: Search,
    type: 'light',
    component: lazy(() => import('./json-studio/routes').then((m) => ({ default: m.JsonQueryRoute }))),
    faqIcon: Search,
    faq: [
      { question: "Is it safe to run any query?", answer: "Yes. Queries are interpreted, never run as JavaScript, with limits on time and size. A runaway query is stopped." },
      { question: "How does SQL work on JSON?", answer: "The first list of objects becomes a table named data (nested values as JSON text), queried with SQLite in your browser." },
      { question: "Where are saved queries kept?", answer: "Only in this browser, and only the ones you save. Your JSON is not stored." }
    ]
  },
  {
    id: 'json-to-code',
    name: 'JSON to Code',
    description: 'Turn JSON into types and models for TypeScript, Zod, Python, Pydantic, Go, Rust, Java, Kotlin, C#, Swift, Dart, GraphQL, Prisma, SQL and 15 more, with your names, naming style and optional fields.',
    path: 'json-to-code',
    category: 'Data',
    tags: ['json to typescript', 'json to go', 'json to python', 'json to java', 'json to kotlin', 'json to rust', 'json to zod', 'json to pydantic', 'json to c#', 'json to swift', 'json to dart', 'json to graphql', 'json to prisma', 'json to sql', 'quicktype'],
    inputType: ['json', 'text'],
    outputType: ['text'],
    icon: Code2,
    type: 'light',
    component: lazy(() => import('./json-studio/routes').then((m) => ({ default: m.JsonToCodeRoute }))),
    faqIcon: Code2,
    faq: [
      { question: "Which languages are there?", answer: "TypeScript, Flow, PropTypes, Zod 3 and 4, NestJS DTOs, Mongoose, Java, Kotlin, C#, C++, Go, Rust, Swift, Dart, Objective-C, Python, Pydantic, Ruby, Crystal, Elm, Haskell, Pike, JSON Schema, OpenAPI, GraphQL, Prisma, PostgreSQL and MySQL." },
      { question: "How are optional fields found?", answer: "A field missing from some items of a list becomes optional, a null value nullable, and mixed values become a union. You can also make all fields optional or none." },
      { question: "Is the generated code checked?", answer: "Our tests compile the TypeScript, parse the Python, GraphQL and JavaScript output and validate the schemas; other languages are checked for structure. Review the code before using it." }
    ]
  },
  {
    id: 'json-transform',
    name: 'JSON Transform',
    description: 'Flatten, unflatten, merge, split, dedupe, filter, extract, sort, cast, rename, change key case and mask sensitive values in JSON, with a preview before every change.',
    path: 'json-transform',
    category: 'Data',
    tags: ['flatten json', 'unflatten json', 'merge json', 'dedupe json', 'mask json', 'sort json', 'rename keys', 'camelcase json', 'snake case json'],
    inputType: ['json', 'text'],
    outputType: ['json'],
    icon: ArrowLeftRight,
    type: 'light',
    component: lazy(() => import('./json-studio/routes').then((m) => ({ default: m.JsonTransformRoute }))),
    faqIcon: ArrowLeftRight,
    faq: [
      { question: "Can I undo a transform?", answer: "Yes. Every step is previewed first, and Ctrl+Z (or Undo) brings the earlier document back after applying." },
      { question: "What does Mask do?", answer: "Hides passwords, tokens, keys and similar fields, and can also find e-mails, card numbers and JWTs by their values. Choose full, partial (last digits kept), redact or remove." },
      { question: "Can I repeat the same steps?", answer: "The Pipeline Builder has a JSON Transform step for flows you run again." }
    ]
  },
  {
    id: 'json-converter',
    name: 'JSON Converter',
    description: 'Convert JSON to and from YAML, XML, CSV, TSV, Excel, Parquet, SQL, TOML, HTML and Markdown tables, RSS, JSON Lines, MessagePack, BSON and CBOR. Anything a format cannot hold is listed.',
    path: 'json-converter',
    category: 'Data',
    tags: ['json to yaml', 'json to xml', 'json to csv', 'json to excel', 'json to sql', 'json to toml', 'yaml to json', 'xml to json', 'csv to json', 'json to parquet', 'msgpack', 'bson', 'cbor', 'rss to json'],
    inputType: ['json', 'text', 'csv', 'excel', 'parquet'],
    outputType: ['json', 'text', 'csv', 'excel', 'parquet'],
    icon: Braces,
    type: 'light',
    component: lazy(() => import('./json-studio/routes').then((m) => ({ default: m.JsonConverterRoute }))),
    faqIcon: Braces,
    faq: [
      { question: "Will I lose anything?", answer: "Each format says what it cannot hold before you convert (for example XML has no numbers or null, TOML has no null, CSV flattens nesting), and the result lists what was changed." },
      { question: "Is CSV safe to open in Excel?", answer: "Yes. Cells that start with = + - or @ get a leading ' so spreadsheets do not run them as formulas." },
      { question: "Are XML entities expanded?", answer: "No. XML with DOCTYPE entity declarations is refused, which blocks XXE and “billion laughs” attacks." }
    ]
  },
  {
    id: 'xml-formatter',
    name: 'XML Formatter',
    description: 'Format, minify and check XML, validate it against an XSD, run XPath, read WSDL and SOAP messages, and view it as a tree or as JSON or YAML.',
    path: 'xml-formatter',
    category: 'Data',
    tags: ['xml formatter', 'xml validator', 'xml beautifier', 'minify xml', 'xsd validator', 'xpath', 'wsdl', 'soap', 'xml to json', 'xml tree'],
    inputType: ['text'],
    outputType: ['text'],
    icon: FileCode2,
    type: 'light',
    component: lazy(() => import('./json-studio/tools/XmlTool')),
    faqIcon: FileCode2,
    faq: [
      { question: "How is XSD validation done?", answer: "With libxml2 compiled to WebAssembly, in your browser. Schemas that import others from the web are not fetched." },
      { question: "Is it safe with untrusted XML?", answer: "Yes. DOCTYPE entity declarations are refused, so external entities (XXE) and entity bombs cannot run." },
      { question: "How do I use XPath with namespaces?", answer: "Prefixes declared in the document work as written; elements in the default namespace use the prefix d:, for example //d:item." }
    ]
  },
  {
    id: 'yaml-formatter',
    name: 'YAML Formatter',
    description: 'Format YAML with comments kept, sort keys, minify safely, view it as a tree or JSON, compare two files, and check Kubernetes and Docker Compose files.',
    path: 'yaml-formatter',
    category: 'Data',
    tags: ['yaml formatter', 'yaml validator', 'yaml lint', 'kubernetes yaml', 'docker compose', 'yaml to json', 'sort yaml', 'yaml compare'],
    inputType: ['text'],
    outputType: ['text', 'json'],
    icon: FileText,
    type: 'light',
    component: lazy(() => import('./json-studio/tools/YamlTool')),
    faqIcon: FileText,
    faq: [
      { question: "Are comments kept?", answer: "Yes when formatting and sorting. Minify and conversion to JSON drop them, and say so." },
      { question: "What do the Kubernetes and Compose checks cover?", answer: "Required fields, known keys, names and port ranges of core Kubernetes kinds and Compose services, using schemas built into the page. Custom resources are not covered." },
      { question: "Does it catch duplicate keys and tabs?", answer: "Yes. Duplicate keys, tab indentation and other errors are underlined with their line." }
    ]
  },
  {
    id: 'code-formatter',
    name: 'Code Formatter',
    description: 'Format HTML, CSS, SCSS, Less, JavaScript, TypeScript, JSX, Vue, GraphQL, Markdown, YAML, SQL (13 dialects), TOML, XML and cURL commands. Your code is parsed, never run.',
    path: 'code-formatter',
    category: 'Programming',
    tags: ['code formatter', 'prettier', 'beautify', 'html formatter', 'css formatter', 'javascript formatter', 'typescript formatter', 'sql formatter', 'graphql formatter', 'markdown formatter', 'toml formatter', 'curl formatter'],
    inputType: ['text'],
    outputType: ['text'],
    icon: Code2,
    type: 'light',
    component: lazy(() => import('./json-studio/tools/CodeFormatTool')),
    faqIcon: Code2,
    faq: [
      { question: "Which formatters are used?", answer: "Prettier for web languages, sql-formatter for SQL, and our own printers for TOML (comments kept, data checked unchanged), XML and cURL." },
      { question: "Is my code executed?", answer: "No. It is only parsed and printed, in your browser." },
      { question: "Can it convert cURL to code?", answer: "This tool tidies the command. To turn it into code, use the cURL Converter." }
    ]
  },
  {
    id: 'escape-unescape',
    name: 'Escape / Unescape',
    description: 'Escape or unescape text for JSON, HTML, XML, JavaScript, Java, C#, CSV, SQL strings, regular expressions, URLs, shell arguments and Unicode.',
    path: 'escape-unescape',
    category: 'Developer',
    tags: ['escape json', 'unescape json', 'html entities', 'xml escape', 'javascript string escape', 'java escape', 'csv escape', 'sql escape', 'regex escape', 'url encode', 'shell escape'],
    inputType: ['text'],
    outputType: ['text'],
    icon: Quote,
    type: 'light',
    component: lazy(() => import('./json-studio/tools/EscapeTool')),
    faqIcon: Quote,
    faq: [
      { question: "Should I escape SQL by hand?", answer: "Only for one-off scripts. In application code, use query parameters." },
      { question: "Which HTML entities are read?", answer: "All named entities HTML knows, plus numeric ones like &#233; and &#xE9;." }
    ]
  },
  {
    id: 'encoder-decoder',
    name: 'Encoder / Decoder',
    description: 'Encode and decode Base64, Base64URL, URL, Unicode escapes, HTML entities, hex, binary, octal and gzip/zlib text; inspect UTF-8 characters; decode JWTs (without verifying them).',
    path: 'encoder-decoder',
    category: 'Developer',
    tags: ['encoder', 'decoder', 'base64', 'url encode', 'hex', 'binary', 'unicode', 'utf-8', 'jwt decoder', 'gzip', 'zlib'],
    inputType: ['text'],
    outputType: ['text'],
    icon: Binary,
    type: 'light',
    component: lazy(() => import('./json-studio/tools/EncodeTool')),
    faqIcon: Binary,
    faq: [
      { question: "Does the JWT decoder verify tokens?", answer: "No. It shows the header and payload a token claims. Only a check with the signing key, on your server, proves a token is genuine." },
      { question: "What does the UTF-8 inspector show?", answer: "Each character with its code point, UTF-8 bytes and kind, with invisible ones like zero-width spaces and byte-order marks highlighted." }
    ]
  },
  {
    id: 'password-generator',
    name: 'Password Generator',
    description: 'Make strong passwords, PINs and OTP codes in your browser, with a strength meter and easy-to-read option.',
    path: 'password-generator',
    category: 'Security',
    tags: ['password', 'security', 'generator', 'strong password', 'secure pass', 'random string'],
    inputType: [],
    outputType: ['text'],
    icon: Key,
    type: 'light',
    component: lazy(()=> import('./password-generator')),
    faqIcon: Key,
    faq: [
      { question: "Are these passwords secure?", answer: "Yes, we use the industry-standard 'Crypto.getRandomValues()' API to ensure truly random and high-entropy passwords." },
      { question: "Is my password saved anywhere?", answer: "Never. Passwords are generated locally and are not stored in our database, logs, or your browser's history." },
      { question: "How long should a strong password be?", answer: "We recommend at least 16 characters with a mix of uppercase, lowercase, numbers, and special symbols for maximum security." },
      { question: "Can it make a PIN or OTP code?", answer: "Yes. Pick PIN for a 4-digit code or OTP code for 6 digits. Number-only codes always use all ten digits." }
    ]
  },
  {
    id: 'text-to-slug',
    name: 'Text to Slug',
    description: 'Turn a title into a clean URL slug. Pick a separator, drop little words, set a max length, add a prefix, make a whole list unique and check it for SEO.',
    path: 'text-to-slug',
    category: 'String',
    tags: ['text', 'slug', 'url', 'seo', 'link cleaner', 'slugify'],
    inputType: ['text'],
    outputType: ['text'],
    icon: Type,
    type: 'light',
    component: lazy(()=> import('./text-to-slug')),
    faqIcon: Type,
    faq: [
      { question: "What is a URL slug?", answer: "The end part of a web address that names the page. In example.com/blog/my-first-post the slug is my-first-post." },
      { question: "What happens to accents and symbols?", answer: "Accents become plain letters (\u00e9 \u2192 e, \u00df \u2192 ss). Turn on Spell out symbols to turn & into and, % into percent and so on." },
      { question: "Can I make many slugs at once?", answer: "Yes. Put one title on each line. Open List to keep them unique (-2, -3) and download them as a CSV." },
      { question: "How long should a slug be?", answer: "Short is better: 3 to 5 words, under 60 characters. Set a max length in Style and it cuts at a whole word." }
    ]
  },
  {
    id: 'base64-encoder',
    name: 'Base64 Encoder/Decoder',
    description: 'Encode or decode Base64 for text and files. It spots the type for you, shows images, decodes JWTs with their expiry, and does URL-safe and data URL output.',
    path: 'base64-encoder',
    category: 'Data',
    tags: ['base64', 'encode', 'decode', 'binary to text', 'data encoding'],
    inputType: ['text'],
    outputType: ['text'],
    icon: Hash,
    type: 'light',
    component: lazy(()=> import('./base64-encoder')),
    faqIcon: Hash,
    faq: [
      { question: "What is Base64 used for?", answer: "It turns files and binary data into plain text, so you can put them in JSON, emails, CSS or a URL." },
      { question: "Can I encode a file?", answer: "Yes. Drop or upload any file. You get its Base64 or a ready data URL. Images show a preview." },
      { question: "Can it read a JWT?", answer: "Yes. Paste the token and open JWT to see its header, payload and whether it has expired. The signature is not checked." },
      { question: "Is it safe to decode unknown Base64?", answer: "Yes. Decoding only turns it back into text or a file. Nothing is run and nothing leaves your device." }
    ]
  },
  {
    id: 'qr-generator',
    name: 'QR Code Generator',
    description: 'Make a QR code for a link, text, email, phone, WhatsApp, WiFi or contact card. Pick a ready style, change colours, add your logo, and download PNG, SVG or PDF.',
    path: 'qr-generator',
    category: 'Media',
    tags: ['qr', 'code', 'generator', 'barcode', 'link sharing', 'mobile link'],
    inputType: ['text', 'url'],
    outputType: ['image'],
    icon: QrCode,
    type: 'heavy',
    component: lazy(() => import('./qr-generator')),
    faqIcon: QrCode,
    faq: [
      { question: "Do these QR codes expire?", answer: "No, the QR codes generated are 'static', meaning the data is encoded directly into the pattern. They will work forever as long as the destination remains active." },
      { question: "Can I add my own logo?", answer: "Yes. Open the Logo panel and choose or paste an image. Keep scan safety on Highest (in Styles) so the code still scans with the logo in the middle." },
      { question: "Which file format is best for printing?", answer: "SVG. It stays sharp at any size. For a quick image, PNG in Large (2048 px) is plenty for posters and menus." },
      { question: "Will a coloured QR code still scan?", answer: "Yes, if the pattern is clearly darker than the background. The editor warns you when the colours are too close." }
    ]
  },
  {
    id: 'timestamp-converter',
    name: 'Timestamp Converter',
    description: 'Turn Unix timestamps into dates and dates into timestamps. Works with seconds, milliseconds, microseconds and nanoseconds, shows time zones, and finds the time between two dates.',
    path: 'timestamp-converter',
    category: 'Time',
    tags: ['time', 'date', 'timestamp', 'unix', 'epoch', 'converter'],
    inputType: ['number', 'text'],
    outputType: ['text'],
    icon: Clock,
    type: 'light',
    component: lazy(()=> import('./timestamp-converter')),
    faqIcon: Clock,
    faq: [
      { question: "What is a Unix timestamp?", answer: "The number of seconds since 1 January 1970 (UTC). Computers use it to store time." },
      { question: "Seconds or milliseconds?", answer: "It guesses from the number of digits: 10 for seconds, 13 for milliseconds, 16 for microseconds and 19 for nanoseconds." },
      { question: "Can I convert many at once?", answer: "Yes. Paste one per line and you get a list you can copy." },
      { question: "Can I see the time in other cities?", answer: "Yes. Open Time zones and pick the cities your team works in." }
    ]
  },
  {
    id: 'unit-converter',
    name: 'Unit Converter',
    description: 'Convert length, weight, temperature, area, volume, speed, data, time, energy, pressure, fuel, angle, power and frequency. Type in either box and see the value in every unit at once.',
    path: 'unit-converter',
    category: 'Math',
    tags: ['unit', 'convert', 'measure', 'metric', 'imperial', 'calculator'],
    inputType: ['number'],
    outputType: ['number'],
    icon: Ruler,
    type: 'light',
    component: lazy(()=> import('./unit-converter')),
    faqIcon: Ruler,
    faq: [
      { question: "How accurate are the conversions?", answer: "They use exact factors, like 1 inch = 2.54 cm. Pick Auto or a fixed number of decimal places in Numbers." },
      { question: "Can I convert both ways?", answer: "Yes. Type in either the From or To box and the other one updates. Swap flips the units." },
      { question: "Can I see all units at once?", answer: "Yes. The bottom of the page lists the value in every unit of that kind, each with a copy button." },
      { question: "Does it keep my history?", answer: "Conversions you copy or swap are listed in History for this visit only." }
    ]
  },
  {
    id: 'bmi-calculator',
    name: 'BMI Calculator',
    description: 'Work out your BMI in kg and cm or lb and feet. See your healthy weight range, daily calories for how active you are, an estimated body fat and your waist-to-height ratio.',
    path: 'bmi-calculator',
    category: 'Health',
    tags: ['bmi', 'health', 'fitness', 'body mass', 'weight tracker', 'fat index'],
    inputType: ['number'],
    outputType: ['number'],
    icon: Activity,
    type: 'light',
    component: lazy(()=> import('./bmi-calculator')),
    faqIcon: Activity,
    faq: [
      { question: "What is a healthy BMI?", answer: "For most adults, 18.5 to 24.9. For Asian adults the WHO suggests up to 23; turn on Asian limits in Settings." },
      { question: "Is BMI right for everyone?", answer: "No. It does not tell muscle from fat, so it can be off for athletes, older people and during pregnancy. Use it as a guide." },
      { question: "How are calories worked out?", answer: "With the Mifflin\u2013St Jeor formula, using your age, sex, height, weight and how active you are." },
      { question: "Does this tool save my health data?", answer: "No. Everything is worked out on your device and nothing is sent or stored." }
    ]
  },
  {
    id: 'random-data',
    name: 'Random Data Generator',
    description: 'Make realistic fake data for testing: names, emails, addresses, prices, dates and more. Start from a template, pick a country, and get up to 10,000 rows as JSON, CSV, SQL or Excel.',
    path: 'random-data',
    category: 'Data',
    tags: ['random', 'data', 'mock', 'json', 'faker', 'test data', 'dataset', 'fake data', 'dummy data', 'csv', 'sql'],
    inputType: [],
    outputType: ['json', 'csv'],
    icon: Database,
    type: 'light',
    component: lazy(()=> import('./random-data')),
    faqIcon: Database,
    faq: [
      { question: "Is any of this data real?", answer: "No. Every name, email, address and card number is made up, so it's safe for demos and tests. Card numbers pass format checks but can't be charged." },
      { question: "Can I get the same data again?", answer: "Yes. Settings shows a seed number. The same number, fields and country always make the same rows, so you can share it with your team." },
      { question: "Can I make nested JSON?", answer: "Yes. Add a group for objects like customer { name, email }, or turn on Make it a list for arrays. CSV and Excel flatten them into columns like customer.name." },
      { question: "Which formats can I download?", answer: "JSON, JSON Lines, CSV, TSV, Excel, Parquet, SQL, Markdown, HTML, XML and YAML." }
    ]
  },
  {
    id: 'hash-generator',
    name: 'Hash Generator',
    description: 'Make MD5, SHA-1, SHA-256, SHA-384, SHA-512 and CRC-32 hashes of text or files. Sign with a secret key (HMAC), check a hash matches, and download checksums.',
    path: 'hash-generator',
    category: 'Security',
    tags: ['hash', 'md5', 'sha', 'security', 'checksum', 'fingerprint', 'integrity'],
    inputType: ['text'],
    outputType: ['text'],
    icon: Hash,
    type: 'light',
    component: lazy(()=> import('./hash-generator')),
    faqIcon: Hash,
    faq: [
      { question: "Which hash should I use?", answer: "SHA-256. MD5 and SHA-1 are fine for quick file checks but are not safe for security." },
      { question: "Can I check a downloaded file?", answer: "Yes. Add the file, open Verify and paste the hash from the website. It tells you if they match." },
      { question: "What is HMAC?", answer: "A hash signed with a secret key. APIs and webhooks use it to prove a message is real. Open Secret key to make one." },
      { question: "Can I add moving text, stickers and transitions?", answer: "Yes. Under Layers add text, shapes, emoji, pictures or a watermark, drag them on the picture, and pick how they come in, keep moving and go out. Keyframes move a layer along a path. Under Transitions pick from 31 transitions between frames. Templates give ready starting points." },
      { question: "Are my files uploaded?", answer: "No. Hashing runs in your browser; your text and files never leave your device." }
    ]
  },
  {
    id: 'text-case-converter',
    name: 'Text Case Converter',
    description: 'Change text to Sentence case, lower case, UPPER CASE, Title Case, camelCase, PascalCase, snake_case, kebab-case and more, with live word and character counts.',
    path: 'text-case-converter',
    category: 'String',
    tags: ['text', 'case', 'camelcase', 'uppercase', 'lowercase', 'formatter'],
    inputType: ['text'],
    outputType: ['text'],
    icon: Type,
    type: 'light',
    component: lazy(()=> import('./text-case-converter')),
    faqIcon: Type,
    faq: [
      { question: "Which cases are supported?", answer: "15 in total. Writing: Sentence case, lower case, UPPER CASE, Title Case and Capitalized Case. Code: camelCase, PascalCase, snake_case, kebab-case, CONSTANT_CASE, dot.case and path/case. Fun: alternating, inverse and reversed text." },
      { question: "What is the difference between Title Case and Capitalized Case?", answer: "Title Case follows headline style, so small words like \"of\", \"the\" and \"in\" stay small. Capitalized Case gives every word a capital letter." },
      { question: "How do code cases handle several lines?", answer: "Each line becomes its own name, so a list of labels turns into a list of variables in one go." },
      { question: "Does it support non-English characters?", answer: "Yes, our converter is fully compatible with UTF-8 characters, ensuring proper case shifting for accented letters and international scripts." },
      { question: "Is there a limit on text length?", answer: "There is no strict limit. You can paste entire documents or long code snippets, and the conversion will be nearly instantaneous." }
    ]
  },
  {
    id: 'word-counter',
    name: 'Word & Character Counter',
    description: 'Count words, characters, sentences and reading time as you type. Set limits for X, Instagram or meta descriptions, see your top keywords and check how easy your text is to read.',
    path: 'word-counter',
    category: 'Writing',
    tags: ['word', 'count', 'text', 'character count', 'reading time', 'sentences'],
    inputType: ['text'],
    outputType: ['number'],
    icon: FileText,
    type: 'light',
    component: lazy(()=> import('./word-counter')),
    faqIcon: FileText,
    faq: [
      { question: "Does it count spaces as characters?", answer: "Both. Characters on the page counts spaces; open Counts to see characters without spaces too." },
      { question: "Is the reading time accurate?", answer: "It uses an average silent reading speed of 238 words a minute, and 150 words a minute for speaking time." },
      { question: "How does it count sentences?", answer: "A sentence ends at . ! ? or … followed by a space, or at a new line." },
      { question: "Can I check a character limit?", answer: "Yes. Open Limits and pick X post, Instagram caption, meta description and more, or set your own. The bar on the page shows how much room is left." },
      { question: "What is the reading ease score?", answer: "A score from 0 to 100 based on sentence length and word length. Higher is easier; 60 and above is plain English. It works best for English text." }
    ]
  },
  {
    id: 'tinyurl-generator',
    name: 'TinyURL Generator',
    description: 'Generate short, readable URLs for long links instantly within your browser.',
    path: 'tinyurl-generator',
    category: 'Network',
    tags: ['url', 'shortener', 'link', 'tinyurl', 'bitly', 'redirect'],
    inputType: ['url'],
    outputType: ['url'],
    icon: Link2,
    type: 'light',
    component: lazy(()=> import('./tinyurl-generator')),
    faqIcon: Link2,
    faq: [
      { question: "How long do the shortened links last?", answer: "Links generated through our TinyURL integration are permanent and do not expire. They will continue to redirect as long as the original destination remains active." },
      { question: "Can I extract the original URL from a short link?", answer: "Yes! Use our 'Expand URL' tab to resolve any shortened link (TinyURL, Bitly, etc.) back to its original destination without having to click it first." },
      { question: "Is there a CLI for this?", answer: "Yes! We provide the equivalent cURL command for every shortened URL, allowing you to integrate redirection checks directly into your scripts." }
    ]
  },
  {
    id: 'image-to-gif',
    name: 'GIF Maker',
    description: 'Make GIFs from images, videos, text or other GIFs, with moving text and transitions.',
    path: 'image-to-gif',
    category: 'Media',
    tags: ['image', 'gif', 'convert', 'animation', 'slideshow', 'video to gif', 'gif maker', 'sprite sheet', 'gif editor', 'text to gif', 'transitions'],
    inputType: ['image'],
    outputType: ['image'],
    icon: ImagePlay,
    type: 'heavy',
    component: lazy(() => import('./image-to-gif')),
    faqIcon: ImagePlay,
    faq: [
      { question: "What can I turn into a GIF?", answer: "Several images, a video clip (you pick the start and end), a sprite sheet, or an existing GIF, animated WebP or APNG that you want to edit. You can mix them in one animation." },
      { question: "How do I change the speed?", answer: "Under Timing, set the frames per second for every frame, or the playback speed. To hold one frame longer, select it and change ‘Shows for’ on the right." },
      { question: "How do I make the GIF smaller?", answer: "Under Export, pick Small, use fewer colours, a smaller output size, or keep every second frame. The size shown after you create the GIF is the real file size, not a guess." },
      { question: "Can I add moving text, stickers and transitions?", answer: "Yes. Under Layers add text, shapes, emoji, pictures or a watermark, drag them on the picture, and pick how they come in, keep moving and go out. Keyframes move a layer along a path. Under Transitions pick from 31 transitions between frames. Templates give ready starting points." },
      { question: "Are my files uploaded?", answer: "No. Everything, including the GIF encoding, runs in your browser. Your images and videos never leave your device." }
    ]
  },
  {
    id: 'merge-pdf',
    name: 'Merge PDF Online',
    description: 'Combine PDFs and images into one file. Arrange pages, add page numbers, a watermark, bookmarks and a password. Nothing is uploaded.',
    path: 'merge-pdf',
    category: 'Document',
    tags: ['pdf', 'merge', 'document', 'combine pdf', 'join pdf', 'interleave pdf', 'page numbers', 'pdf bookmarks', 'images to pdf', 'pdf password'],
    inputType: ['pdf'],
    outputType: ['pdf'],
    icon: Files,
    type: 'heavy',
    component: lazy(() => import('./merge-pdf')),
    faqIcon: Files,
    faq: [
      { question: "Is there a limit to how many PDFs I can merge?", answer: "There is no set limit. Everything runs on your device, so the limit is your device's memory. Hundreds of pages merge in about a second on a modern laptop." },
      { question: "Can I reorder, turn or delete single pages?", answer: "Yes. Every page is shown as a thumbnail. Drag pages to move them, select them to turn, duplicate or delete them, and add blank pages anywhere. Ctrl+Z undoes any change." },
      { question: "Can I merge scanned fronts and backs?", answer: "Yes. Choose Interleave to take one page from each file in turn, and tick Last page first for a back-side scan made in reverse order. You can also take only odd or even pages, or a range such as 1-3, 8." },
      { question: "Are bookmarks and links kept?", answer: "Bookmarks and links inside your files are kept when the pages they point to are kept. You can also add a bookmark for each section, a clickable contents page, a cover and title pages." },
      { question: "Can I open a password-protected PDF?", answer: "Yes, after you type its password. Its pages are added as high-quality images, because the merging library cannot copy encrypted pages directly, so their text is not selectable in the result." },
      { question: "How strong is the password protection?", answer: "The result is encrypted with AES-256, the current PDF standard. Limits on printing, copying and editing are respected by most PDF apps, but not every app enforces them." },
      { question: "Is my private document data uploaded?", answer: "No. Your files are read, merged and encrypted in your browser with pdf-lib and PDF.js. Nothing is sent to a server." }
    ]
  },
  {
    id: 'word-to-pdf',
    name: 'Word to PDF Converter',
    description: 'Turn Word, OpenDocument, RTF, HTML, Markdown and text files into PDFs with real text. Edit, add page numbers, a cover, contents and a watermark, then download one PDF or a ZIP.',
    path: 'word-to-pdf',
    category: 'Document',
    tags: ['word', 'pdf', 'convert', 'docx to pdf', 'docx', 'odt', 'rtf', 'markdown to pdf', 'html to pdf', 'office'],
    inputType: ['word'],
    outputType: ['pdf'],
    icon: FileDown,
    type: 'heavy',
    component: lazy(() => import('./word-to-pdf')),
    faqIcon: FileDown,
    faq: [
      { question: "Which files can I convert?", answer: "Word documents (.docx, .docm, .dotx), OpenDocument text (.odt), Rich Text (.rtf), web pages (.html, .htm, .xhtml), Markdown (.md) and plain text (.txt). Old binary Word files (.doc) are not supported: open them in Word, LibreOffice or Google Docs and save as .docx first." },
      { question: "Will the PDF look exactly like Word?", answer: "Close, but not pixel for pixel. Text, headings, lists, tables, pictures, links, headers, footers and footnotes are laid out again by our own engine. Charts, SmartArt and drawn shapes are left out, floating pictures are placed in the text, and columns become one column. The preview shows the result before you download." },
      { question: "Is the text selectable and searchable?", answer: "Yes. The PDF has real text with fonts built in, not pictures of pages. Fonts that are not available are replaced with open fonts of the same widths where possible, such as Carlito for Calibri." },
      { question: "Does it work with other languages?", answer: "Yes. Latin, Greek, Cyrillic, Arabic, Hebrew, Hindi and other Indian scripts, Thai and more are built in, including right-to-left text. Chinese, Japanese and Korean need a font from your device or a font file you add, which the Output tab offers when needed." },
      { question: "Can I convert many files at once?", answer: "Yes. Add up to 50 documents and get a PDF for each in one ZIP file, or combine them into one PDF with a bookmark for each document." },
      { question: "Can I change the document before converting?", answer: "Yes. Edit view lets you change text, styles, lists, tables, pictures and page breaks. You can also set the header and footer, text size, line spacing, paper size, orientation, margins, page numbers, a cover page, a clickable contents page and a watermark." },
      { question: "Is my document uploaded?", answer: "No. Reading, editing and making the PDF all happen in your browser. Nothing is sent to a server. You can add a password with AES-256 encryption." }
    ]
  },
  {
    id: 'diff-checker',
    name: 'Diff Checker',
    description: 'Compare two versions of text, code, JSON, XML, YAML, CSV or Excel, PDF, Word, images, HTML, logs, folders or any file. Ignore what does not matter, merge three ways and download a report. Runs in your browser.',
    path: 'diff-checker',
    category: 'Developer',
    tags: ['diff', 'compare', 'text compare', 'code diff', 'json diff', 'xml diff', 'yaml diff', 'csv compare', 'excel compare', 'pdf compare', 'word compare', 'image compare', 'folder compare', 'zip compare', 'hex diff', 'three-way merge', 'patch'],
    inputType: ['text', 'json', 'csv', 'excel', 'pdf', 'word', 'image', 'any'],
    outputType: ['text', 'json', 'csv', 'excel', 'pdf'],
    acceptsHandoff: true,
    icon: FileDiff,
    type: 'heavy',
    component: lazy(() => import('./diff-checker')),
    faqIcon: FileDiff,
    faq: [
      { question: "What can I compare?", answer: "Plain text, source code in about 25 languages, JSON, XML, YAML, TOML and .env files, CSV, TSV and Excel workbooks, PDFs, Word, OpenDocument and Markdown documents, images, HTML pages, log files, folders and ZIP files, and any binary file byte by byte. There is also a three-way merge and a batch mode for many file pairs." },
      { question: "Can I ignore small differences?", answer: "Yes. Ignore spacing, indentation, trailing spaces, blank lines, capitals, line endings, punctuation, comments or line order, plus timestamps, UUIDs and request IDs. Add your own words, lines or regular expressions, set a tolerance for numbers, or use a preset for logs, API responses, code or config files. The original text is never changed; lines that only match after your rules are marked." },
      { question: "How are JSON, YAML and XML compared?", answer: "By meaning. Key order, spacing and quoting do not count. Lists can be matched by position, by a key such as id, or in any order, and paths can be ignored. You get each change with its path and line, and can download a JSON Patch (RFC 6902) or Merge Patch (RFC 7386). XML entities are never expanded and YAML is read safely." },
      { question: "Does it compare Excel formulas?", answer: "Yes. Rows can be matched by key columns, and saved values, formulas and number formats are compared separately. Formulas are compared as text; they are never run or recalculated, so results are the values the file saved. You can download the changes as CSV or an annotated workbook." },
      { question: "How does PDF comparison work?", answer: "Text is read page by page and pages are matched by content, so inserted, removed and moved pages are found. Changed lines are boxed on the rendered pages. A visual mode compares pixels, and scanned pages can be read with OCR. Layout and reading order in PDFs are a best guess." },
      { question: "Is anything uploaded?", answer: "No. Every comparison runs in your browser, in a background worker. Files are not sent anywhere, HTML previews run with scripts removed in a locked sandbox, and history is off unless you turn it on (it stays in this browser)." },
      { question: "Can I add notes and come back later?", answer: "Yes. Add a note to any change, or double-click a changed line, and notes appear in every report. Save the comparison as a project to keep both versions, your settings and notes in this browser, or export it as a .diffproj file to open somewhere else." }
    ]
  },
  {
    id: 'compression-tool',
    name: 'Compression Tool',
    description: 'Compress and decompress with gzip, Brotli, Zstandard, LZ4, Snappy, LZMA, bzip2 and more; encode Base64, hex or Base85; benchmark algorithms on your data, compare JSON with MessagePack, CBOR, Protobuf and Avro, and open ZIP and TAR archives. All in your browser.',
    path: 'compression-tool',
    category: 'Data',
    tags: ['compress', 'decompress', 'gzip', 'zlib', 'deflate', 'brotli', 'zstd', 'zstandard', 'lz4', 'snappy', 'lzma', 'bzip2', 'lz-string', 'base64', 'base32', 'base58', 'base85', 'hex', 'benchmark', 'messagepack', 'cbor', 'protobuf', 'avro', 'zip', 'tar', 'checksum', 'crc32', 'sha256', 'http compression', 'content-encoding', 'payload', 'size reduction'],
    inputType: ['text', 'json'],
    outputType: ['text', 'json'],
    acceptsHandoff: true,
    icon: Minimize2,
    type: 'heavy',
    component: lazy(() => import('./compression-tool')),
    faqIcon: Minimize2,
    faq: [
      { question: "Gzip, Brotli or Zstandard: which should I use?", answer: "For web responses, Brotli gives the smallest files for pre-compressed static assets and gzip is accepted everywhere. Zstandard is fast at every level and close to Brotli in size at high levels, which suits logs, storage and APIs you control. The Benchmark tab measures all of them on your own data and explains each recommendation." },
      { question: "Is compressed or Base64 data encrypted?", answer: "No. Anyone can unpack compressed data or decode Base64. They make data smaller or safe to paste, not secret. To keep something confidential, encrypt it (compress first, then encrypt)." },
      { question: "Why did my data get bigger?", answer: "Very short input, random data, and files that are already compressed (JPEG, PNG, MP4, ZIP) have no repetition left to remove, so the header and Base64 overhead make them larger. Text, JSON, CSV, logs and code usually shrink by 60–90%." },
      { question: "Can it detect how data was compressed?", answer: "Formats with a header (gzip, zlib, Zstandard, LZ4 frame, bzip2, .lzma, ZIP, TAR) are recognised from their first bytes and confirmed with a test decode, and the confidence is shown. Raw Deflate, Brotli and raw Snappy have no header, so they can only be guessed; you can always pick the algorithm yourself." },
      { question: "Which serialization format is smallest?", answer: "Binary formats such as MessagePack, CBOR, Protobuf and Avro are usually smaller than JSON before compression, but the gap often shrinks after gzip or Zstandard because JSON's repeated keys compress well. The Serialization tab measures both and lists any value a format cannot represent exactly." },
      { question: "Is anything uploaded?", answer: "No. Compression, benchmarks, archives and checksums run in your browser, in background workers. Nothing is sent to a server or to analytics. Presets and history keep settings only; your data is stored only if you save a project yourself." }
    ]
  },
  {
    id: 'data-visualizer',
    name: 'Data Visualizer',
    description: 'Visualize, filter, and chart JSON and CSV datasets dynamically.',
    path: 'data-visualizer',
    category: 'Data',
    tags: ['data', 'chart', 'visualize', 'json', 'csv', 'graph', 'dashboard'],
    inputType: ['json', 'csv'],
    outputType: ['image'],
    acceptsHandoff: true,
    icon: BarChart2,
    type: 'heavy',
    component: lazy(() => import('./data-visualizer')),
    faqIcon: BarChart2,
    faq: [
      { question: "What file formats are supported?", answer: "We support standard JSON arrays and CSV files. For CSV, we automatically detect headers and parse data types like numbers and booleans." },
      { question: "Can I visualize large datasets?", answer: "Yes! Our visualizer can handle thousands of rows efficiently. For the best performance with charts, we recommend using datasets under 5,000 rows." },
      { question: "Is my data privacy protected?", answer: "Absolutely. All data parsing, filtering, and chart rendering happen locally in your browser. Your data is never uploaded to any server." }
    ]
  },
  // ── Creative Design Tools ───────────────────────────────────────────────────
  {
    id: 'svg-tracer',
    name: 'SVG Tracer',
    description: 'Turn PNG and JPG images into real SVG vectors. 15 tracing modes for logos, icons, signatures, line art, pixel art and photos, with image clean-up, before/after comparison and colour editing.',
    path: 'svg-tracer',
    category: 'Creative',
    tags: ['svg', 'vector', 'image', 'trace', 'figma', 'raster to vector', 'outline', 'png to svg', 'jpg to svg', 'image vectorizer', 'logo vectorizer', 'signature to svg', 'centerline', 'pixel art to svg'],
    inputType: ['image'],
    outputType: ['image'],
    icon: ScanLine,
    type: 'heavy',
    component: lazy(() => import('./svg-tracer')),
    faqIcon: ScanLine,
    faq: [
      { question: "What is an SVG tracer used for?", answer: "It converts raster images (like PNG or JPG) into vector paths (SVG). This allows you to scale the result infinitely without any loss of quality." },
      { question: "Which tracing mode should I pick?", answer: "Open your image and the tool suggests one from its colours, edges and noise. Logo and Icon suit flat artwork, Signature and Pencil sketch suit scans and photos of paper, Centerline turns line drawings into single strokes, Pixel art keeps exact squares, and Photo keeps the most detail." },
      { question: "What is the difference between Outline and Centerline?", answer: "Outline draws the edges of each dark shape, so a thick line becomes two strokes. Centerline thins each line down to its middle and draws one stroke, with a width that matches the original line." },
      { question: "Can I edit the colors after tracing?", answer: "Yes. The Colours tab lists every traced colour with its path count. Change it with HEX, RGB or HSL, set opacity, hide, lock, reorder or remove it, merge similar colours, or apply a palette. Undo works on every edit, and you can export the palette as HEX, CSS variables or JSON." },
      { question: "Why is my traced photo so large?", answer: "Photos are full of gradients and texture, which become thousands of small flat shapes. Use fewer colours, raise Minimum object area, or posterize the photo on the Adjust tab for a lighter, editable file." },
      { question: "Is my image uploaded?", answer: "No. Decoding, preprocessing and tracing run in your browser in a background worker. SVG files you open are cleaned of scripts and external links before they are drawn." }
    ]
  },
  {
    id: 'image-filter',
    name: 'Image Filter',
    description: '127 photo filters you can stack as layers with blend modes and masks, 56 presets, curves, levels, colour balance, text and stickers.',
    path: 'image-filter',
    category: 'Creative',
    tags: ['filter', 'photo filter', 'halftone', 'dither', 'sketch', 'vintage', 'glitch', 'curves', 'levels', 'image', 'effects', 'photo edit', 'layers', 'mask', 'blend modes', 'presets'],
    inputType: ['image'],
    outputType: ['image'],
    icon: Wand2,
    type: 'heavy',
    component: lazy(() => import('./image-filter')),
    faqIcon: Wand2,
    faq: [
      { question: "What kind of effects can I apply?", answer: "127 filters in 12 groups: photo basics, cinematic, retro and film, colour, painting, pencil and ink, halftone and print, pixel and dither, glitch, blur, distort, and texture and light. Every filter has its own settings, and you can add pro adjustments (exposure, shadows, highlights, clarity and more), curves, levels, colour balance, gradient maps, text and stickers." },
      { question: "Can I combine filters?", answer: "Yes. Every filter is a layer in a stack (the Layers tab). Each layer has its own intensity, opacity and blend mode (multiply, screen, overlay, soft light and more), can be hidden, duplicated, deleted or dragged into a new order, and works on the result of the layers below. Your photo itself never changes, and undo covers every step." },
      { question: "Can I apply a filter to only part of the photo?", answer: "Yes. Give any layer a mask: a box, oval, radial or linear gradient, a shape you click out, a colour range, or the main subject (found by the Background Remover's AI on your device). Paint the effect in or erase it with a brush, then invert, grow, shrink or soften the edge." },
      { question: "Can I save my own presets?", answer: "Yes. Save the current look under a name on the Presets tab. It is kept in this browser only, and you can delete it, favourite it, or export your presets as a JSON file and import them elsewhere." },
      { question: "Does the filter change my photo's resolution?", answer: "No. The preview is made from a smaller copy so sliders stay quick, but Download runs the same filter on the full photo (up to 8192 px on the long side), and sizes in the settings scale with it, so the result looks like the preview." },
      { question: "Is my photo uploaded?", answer: "Never. All the work happens in your browser, in a background thread on your own device. Nothing is sent to a server." },
      { question: "Is this tool free for commercial use?", answer: "Yes. The images are yours, we add no watermark and claim no rights to them." }
    ]
  },
  {
    id: 'pixel-art',
    name: 'Pixel Art Generator',
    description: 'Turn photos into pixel art with retro and pastel palettes, dithering and a live preview.',
    path: 'pixel-art',
    category: 'Creative',
    tags: ['pixel', 'retro', 'art', 'image', 'gameboy', 'nes', '8-bit', 'pixelate'],
    inputType: ['image'],
    outputType: ['image'],
    icon: Grid3x3,
    type: 'heavy',
    component: lazy(() => import('./pixel-art')),
    faqIcon: Grid3x3,
    faq: [
      { question: "How does the 'Palette' system work?", answer: "Every pixel snaps to the nearest colour in the palette you pick: retro sets like Handheld (4 greens) and 8-bit, or soft ones like Pastel and Studio. Turn on dithering to mix pixels for in-between shades." },
      { question: "What is the best pixel size for icons?", answer: "For classic 8-bit style icons, we recommend a 32x32 or 64x64 grid. You can adjust the 'Grid Size' to find the perfect balance between detail and pixelation." },
      { question: "Can I export my art as a high-res image?", answer: "Yes! When you download, we automatically upscale the result using nearest-neighbor interpolation, so your pixel art remains sharp and crisp at any size without becoming blurry." }
    ]
  },
  {
    id: 'pattern-generator',
    name: 'Pattern Generator',
    description: '322 seamless SVG patterns in 21 collections. Customise colours, size, rotation and stroke, then export SVG, PNG, CSS or React.',
    path: 'pattern-generator',
    category: 'Creative',
    tags: ['pattern', 'geometric', 'svg', 'design', 'background', 'texture', 'waves', 'seamless', 'tile', 'plaid', 'pixel'],
    inputType: ['any'],
    outputType: ['image'],
    icon: Shapes,
    type: 'heavy',
    component: lazy(() => import('./pattern-generator')),
    faqIcon: Shapes,
    faq: [
      { question: "Which pattern types are available?", answer: "There are 322 seamless patterns in 21 collections: the original classics, triangles, squares, circles, diamonds, hexagons, stripes, waves, chevrons, zigzags, stars, abstract, Japanese-inspired, floral, Memphis, pixel art, plaid, brick, 3D illusions, organic and minimal. Every one is drawn from SVG geometry in your browser." },
      { question: "Can I use these patterns as website backgrounds?", answer: "Absolutely. We recommend exporting as SVG for web backgrounds, as it's lightweight, resolution-independent, and easy to tile using CSS." },
      { question: "How do I customize the colors?", answer: "Pick one of 24 palettes, or set the background and each pattern colour yourself, with opacity, invert and a transparent background. Turn on My colours in Styles to preview every pattern in your colours." },
      { question: "Which export formats are there?", answer: "A PNG or full-size SVG at any size up to 8000 px, a seamless SVG tile, and copy-ready CSS, SVG markup, a data URI or a React component." }
    ]
  },
  {
    id: 'text-particle',
    name: 'Text Particle Effect',
    description: 'Animated particle text — watch any word explode into dots and reassemble in real-time.',
    path: 'text-particle',
    category: 'Creative',
    tags: ['particle', 'animation', 'canvas', 'text', 'effect', 'explosion', 'dots'],
    inputType: ['text'],
    outputType: ['image'],
    icon: Sparkles,
    type: 'heavy',
    component: lazy(() => import('./text-particle')),
    faqIcon: Sparkles,
    faq: [
      { question: "How do the particles interact with text?", answer: "The particles are automatically distributed across the characters of your text. When you hover or click, the particles react with physics-based forces like explosion or attraction." },
      { question: "Can I record a video of the effect?", answer: "Yes, you can use screen recording tools to capture the animation. The resulting video is perfect for social media intros, landing pages, or digital signage." },
      { question: "Can I change the font style?", answer: "Yes, you can select from a variety of premium fonts and adjust the size and spacing to ensure the particle effect perfectly matches your brand's aesthetic." }
    ]
  },
  {
    id: 'geo-art',
    name: 'Geo Art Generator',
    description: 'Make abstract geometric art from ready styles like Bauhaus, Mid-century and Memphis. Mix 18 shapes, big tiles, symmetry, line art and paper grain, then download a PNG or SVG poster or wallpaper.',
    path: 'geo-art',
    category: 'Creative',
    tags: ['geo', 'geometric', 'art', 'grid', 'abstract', 'svg', 'design', 'procedural'],
    inputType: ['any'],
    outputType: ['image'],
    icon: Shapes,
    type: 'heavy',
    component: lazy(() => import('./geo-art')),
    faqIcon: Shapes,
    faq: [
      { question: "How is the art made?", answer: "Each piece fills a grid with shapes, some spread over 2×2 or 3×3 tiles. Start from a style or press Surprise me, Shuffle for a new layout, and click any tile to turn it, change its shape or swap its colours." },
      { question: "Can I make it my own?", answer: "Yes. Pick from 18 shapes, a colour set or your own colours, add extra shapes on top, mirror it with Symmetry, switch to Line art, and add margin, round corners or paper grain." },
      { question: "Is it good enough to print?", answer: "Yes. Download the SVG for sharp prints at any size, or a PNG up to 1800×2400 px with the Poster size." }
    ]
  },
  {
    id: 'text-background',
    name: 'Text Background Generator',
    description: 'Create premium tilted repeating text backgrounds with custom fonts, colors, tilt and mask shapes. Export as PNG or SVG.',
    path: 'text-background',
    category: 'Creative',
    tags: ['text', 'background', 'pattern', 'font', 'design', 'website', 'typography', 'mask'],
    inputType: ['text'],
    outputType: ['image'],
    icon: Type,
    type: 'heavy',
    component: lazy(() => import('./text-background')),
    faqIcon: Type,
    faq: [
      { question: "What is a 'Text Background'?", answer: "It's an artistic effect where an image or video is clipped to the shape of your text. This creates a high-impact, modern visual style often used in hero sections of websites." },
      { question: "Can I use any font?", answer: "We recommend using thick, bold fonts (like 'Black' or 'Extra Bold' weights) to maximize the visibility of the background inside the characters." },
      { question: "How do I use this on my website?", answer: "You can download the result as a PNG for immediate use. For a more dynamic effect, we provide the CSS code snippet that uses 'background-clip: text' to achieve the same look with live text on your site." }
    ]
  },
  {
    id: 'live-particles',
    name: 'Live Particle Canvas',
    description: 'Interactive particle animations with 9 flows: flower, vortex, rain, stars, your own text and more. Hover to interact, record as video, export as PNG.',
    path: 'live-particles',
    category: 'Creative',
    tags: ['particle', 'animation', 'canvas', 'interactive', 'live', 'record', 'pattern', 'flow'],
    inputType: ['any'],
    outputType: ['image'],
    icon: Sparkles,
    type: 'heavy',
    component: lazy(() => import('./live-particles')),
    faqIcon: Sparkles,
    faq: [
      { question: "How do the particles react to my mouse?", answer: "The particles have built-in physics. Depending on the mode, they will either flee from your cursor, be attracted to it, or swirl around it like a vortex." },
      { question: "Can I use this as a background for my site?", answer: "Yes! While we offer PNG snapshots, you can also copy the Canvas/JavaScript configuration to integrate this interactive background directly into your own web projects." },
      { question: "Does this affect website performance?", answer: "Our engine is highly optimized using the HTML5 Canvas API. It can handle thousands of particles with high frame rates, though we recommend keeping the count under 2,000 for mobile compatibility." }
    ]
  },
  {
    id: 'remove-background',
    name: 'Background Remover',
    description: 'Remove a photo background with in-browser AI, fix edges by hand, then add a new background, shadow or outline, resize for Instagram or shop listings, and save as PNG, JPG or WebP.',
    path: 'remove-background',
    category: 'Creative',
    tags: ['background', 'remove', 'ai', 'magic-eraser', 'transparency', 'image', 'png', 'cutout'],
    inputType: ['image'],
    outputType: ['image'],
    icon: Eraser,
    type: 'heavy',
    component: lazy(() => import('./remove-background')),
    faqIcon: Sparkles,
    faq: [
      { question: "How does the automatic AI work?", answer: "An open segmentation model (ISNet, or MODNet for people) runs in your browser with ONNX Runtime and estimates which pixels belong to the main subject. Results are usually good on clear subjects; hair, glass and busy backgrounds may need the Refine settings or a few brush strokes." },
      { question: "What if the AI picks the wrong thing?", answer: "Use Click subject to point at what to keep (and right-click what to leave out), draw a box around the subject, or switch to Chroma key or Pick colours for plain or green-screen backgrounds. The Erase and Restore brushes fix any remaining area." },
      { question: "Can I put the subject on a new background?", answer: "Yes. Open Design: pick a colour, a fade, your photo blurred, or a picture of your own. Add a shadow or sticker outline, choose a size like Instagram post or Shop listing, and drag the subject to place it." },
      { question: "Which format should I download?", answer: "PNG keeps the see-through parts. JPG is the smallest and best for photos with a background. WebP is small and keeps transparency, but older apps may not open it." },
      { question: "Are my images uploaded?", answer: "No. Images are processed on your device and never uploaded. The first AI run downloads the model files (about 5–90 MB depending on quality); they are stored in your browser so later runs start faster, and you can delete them from the Remove panel." }
    ]
  },
  // ── Pipeline-only Nodes ─────────────────────────────────────────────────────
  {
    id: 'file-share',
    name: 'Temporary File Share',
    description: 'Securely upload and share files, images, and videos. Links expire in 2 days automatically.',
    path: 'file-share',
    category: 'Network',
    tags: ['file', 'share', 'upload', 'cloud', 'storage', 'temporary', 'transfer'],
    inputType: ['any'],
    outputType: ['url'],
    icon: UploadCloud,
    type: 'heavy',
    component: lazy(() => import('./file-share')),
    faqIcon: UploadCloud,
    faq: [
      { question: "How long do my shared files stay active?", answer: "All shared files are automatically deleted after 48 hours for your security and to keep the storage clean." },
      { question: "Is there a file size limit?", answer: "Yes, you can upload files up to 50MB. This limit ensures that the service remains fast for all users while providing ample space." },
      { question: "Which file types are supported?", answer: "We support almost all file types including images, videos, PDFs, and documents. For safety, we do not allow executable binary files." }
    ]
  },
  {
    id: 'image-compressor',
    name: 'Image Compressor',
    description: 'Compress and optimize images (WebP, JPG, PNG) to your target KB size with smart presets and AI fallback.',
    path: 'image-compressor',
    category: 'Media',
    tags: ['compress', 'image', 'optimize', 'webp', 'jpg', 'png', 'shrink', 'resize'],
    inputType: ['image'],
    outputType: ['image'],
    icon: Minimize2,
    type: 'heavy',
    component: lazy(() => import('./image-compressor')),
    faqIcon: Minimize2,
    faq: [
      { question: "Is my image quality affected?", answer: "Our optimizer uses a smart binary search algorithm to find the best quality-to-size ratio. Minor quality loss may occur to hit aggressive target sizes, but we prioritize visual fidelity." },
      { question: "What is the recommended format?", answer: "We recommend WebP. It typically provides 30% better compression than JPEG while maintaining identical visual quality." },
      { question: "Are large files handled?", answer: "Yes! Images under 5MB are processed instantly in your browser. Larger images are seamlessly routed to our edge processing engine for optimal results." }
    ]
  },
  {
    id: 'parquet-converter',
    name: 'Data Converter',
    description: 'Open CSV, Excel, JSON, Parquet, SQLite, Avro and more, even tables in PDFs, look through them in a fast table, clean and edit them, and save as any of 25 formats.',
    path: 'data-converter',
    category: 'Data',
    tags: ['parquet', 'csv', 'json', 'excel', 'xlsx', 'arrow', 'feather', 'xml', 'yaml', 'convert', 'csv to json', 'json to csv', 'parquet viewer', 'csv viewer', 'sql', 'markdown table', 'duckdb', 'data profiling', 'join csv', 'pivot', 'sqlite', 'avro', 'messagepack', 'cbor', 'bson', 'toml', 'protobuf', 'geojson', 'gpx', 'kml', 'pdf table', 'fixed width', 'sql dump'],
    inputType: ['parquet', 'csv', 'json', 'text'],
    outputType: ['csv', 'json', 'text'],
    icon: FileCode,
    type: 'light',
    component: lazy(() => import('./data-converter')),
    faqIcon: FileCode,
    faq: [
      { question: "Which formats can it read and write?", answer: "It reads and writes CSV, TSV, JSON, JSON Lines, XML, YAML, TOML, Excel (.xlsx, .xls, .xlsb), OpenDocument (.ods), Parquet, Arrow, Feather, SQLite, Avro, MessagePack, CBOR, BSON, GeoJSON, fixed-width text and SQL. It also reads Protobuf (with your .proto file), GPX, KML, SQL dumps, ZIP and GZIP archives, and tables in PDF and Word files, and writes Markdown and HTML tables." },
      { question: "Can it read tables from a PDF or Word file?", answer: "Yes, from PDFs that have real text and from tables in .docx files. It works out rows and columns from where the text sits, so check the result: merged cells and wrapped text can land in the wrong place. For scanned pages, read them with the OCR tool first, then use “Open as table” there." },
      { question: "Are big numbers, decimals and dates kept exactly?", answer: "Yes, wherever the target format can hold them. Integers beyond 2^53, long decimals, nanosecond timestamps and time zones are kept in JSON, YAML, Parquet and Arrow. When a format cannot hold something, such as a time zone in Excel, the Export panel lists exactly what changes before you download." },
      { question: "How large a file can it open?", answer: "It depends on your device's memory. Files are read in a background worker and the table only draws the rows on screen, so files with millions of rows work on most computers. Very large files are refused with a message instead of freezing the tab. For Parquet you can read only some columns or rows." },
      { question: "Can I convert many files at once?", answer: "Yes. Switch to Quick, add your files, pick the format and press Convert. Several files download as one ZIP." },
      { question: "Can I filter, join or summarise data?", answer: "Yes. Under Steps you can keep rows that match a formula, add formula columns, join or append other open files, group and summarise, pivot and unpivot, fix types and more. Each step shows how many rows it changed, and you can look at the data after any step." },
      { question: "Can I reuse my steps on other files?", answer: "Yes. Save the steps as a recipe file, then load it for another file, apply it to many files at once in Quick mode, or use it in the Pipeline Builder. The tool tells you which columns a file is missing." },
      { question: "Can I export to a database?", answer: "It writes SQL scripts for PostgreSQL, MySQL or SQLite with CREATE TABLE, a primary key, NOT NULL and batched INSERT, or a PostgreSQL COPY script. Nothing is run for you; read the script and run it yourself." },
      { question: "Can I use SQL?", answer: "Yes. The SQL view runs DuckDB in your browser with every open file as a table. Queries cannot reach the internet or your other files. You can open a result as a new file and download it in any format." },
      { question: "Is it safe to open CSV files in Excel afterwards?", answer: "Text that starts with = + - or @ gets a ' in front by default, so spreadsheets do not run it as a formula. You can turn this off under Export." },
      { question: "Are my files uploaded?", answer: "No. Everything is read and converted in your browser, so private data stays on your device." }
    ]
  },
  {
    id: 'js-compiler',
    name: 'JavaScript IDE Pro',
    description: 'Professional JavaScript environment with real-time console output, Monaco editor, and modern Result Pane.',
    path: 'js-compiler',
    category: 'Programming',
    tags: ['javascript', 'js', 'run', 'playground', 'ide', 'monaco', 'compiler', 'node'],
    inputType: ['text'],
    outputType: ['text'],
    icon: Code2,
    type: 'light',
    component: lazy(() => import('./js-node-compiler')),
    faqIcon: Code2,
    faq: [
      { question: "Is my code executed on a server?", answer: "No, the JavaScript IDE Pro executes your code natively in your browser's sandboxed environment. This ensures 100% privacy and zero latency." },
      { question: "What is the 'Result Pane'?", answer: "The Result Pane is a custom-built output console that captures all 'console.log' statements, errors, and execution metrics in a clean, visual format inspired by professional IDEs." },
      { question: "Can I use modern JavaScript features?", answer: "Yes! Since it runs in your browser, you can use all ES6+ features supported by your browser version, including async/await, optional chaining, and more." }
    ]
  },
  {
    id: 'sql-playground',
    name: 'SQL Playground',
    description: 'WASM-powered scalable PostgreSQL sandbox. Write, run, and test full SQL databases natively in your browser.',
    path: 'sql-playground',
    category: 'Programming',
    tags: ['sql', 'database', 'postgres', 'postgresql', 'query', 'sandbox', 'playground'],
    inputType: ['text'],
    outputType: ['text', 'json'],
    icon: Database,
    type: 'light',
    component: lazy(() => import('./sql-playground')),
    faqIcon: Database,
    faq: [
      { question: "Is my database hosted on a server?", answer: "No, the SQL Playground runs completely locally inside your browser using a WebAssembly (WASM) build of PostgreSQL. Fast, scalable, and 100% private." },
      { question: "Can I persist my database between sessions?", answer: "Currently, databases run in an ephemeral sandbox to ensure a clean testing slate every time you run. It's meant for rapid prototyping, learning, and testing logic." },
      { question: "What SQL dialect is supported?", answer: "Since it is running real PostgreSQL, it supports full PostgreSQL 16 standard syntax, constraints, and features, ensuring perfect parity with production backends." }
    ]
  },
  {
    id: 'curl-converter',
    name: 'cURL to Code Converter',
    description: 'Paste a cURL command and get ready-to-run code in Python, JavaScript, Go, PHP and 30+ more. See what the request sends and hide tokens before sharing.',
    path: 'curl-converter',
    category: 'Programming',
    tags: ['curl', 'convert', 'python', 'javascript', 'api', 'dev', 'http', 'request'],
    inputType: ['text'],
    outputType: ['text'],
    icon: Terminal,
    type: 'light',
    component: lazy(() => import('./curl-converter')),
    faqIcon: Terminal,
    faq: [
      { question: "How do I get a cURL command from my browser?", answer: "Open DevTools (F12), go to the Network tab, right-click a request and choose Copy → Copy as cURL. Windows (cmd) copies work too." },
      { question: "Are my API keys and tokens safe?", answer: "Yes. Everything runs in your browser and nothing is sent anywhere. Turn on Hide secrets to swap tokens, cookies and passwords for YOUR_SECRET before you share the code." },
      { question: "Which languages are supported?", answer: "Python, JavaScript, Node.js, Go, PHP, Java, C#, Rust, Ruby, Swift, Kotlin, Dart and more, plus libraries like Axios, Guzzle and OkHttp, and PowerShell, HTTPie, Wget, HAR and raw HTTP." },
      { question: "Can I see what the request sends?", answer: "Yes. The Request tab breaks it into method, address, query, headers, sign-in and body." }
    ]
  },
  {
    id: 'notes-app',
    name: 'NoteSpace',
    description: 'A fluid, professional block-based notes app with local-first storage, templates, and interactive table management.',
    path: 'notes-app',
    category: 'Writing',
    tags: ['notes', 'writing', 'blocks', 'text', 'editor', 'markdown', 'notion'],
    inputType: ['text', 'any'],
    outputType: ['text', 'any'],
    icon: FileText,
    type: 'heavy',
    component: lazy(() => import('./notes-app')),
    faqIcon: FileText,
    fullScreen: true,
    faq: [
      { question: "Where is my data saved?", answer: "All notes and blocks are saved locally inside your browser using IndexedDB. This ensures maximum privacy, offline support, and speed." },
      { question: "Can I use templates?", answer: "Yes! Use the Sidebar to add pre-built templates for Students, Classrooms, and more to jumpstart your productivity." },
      { question: "How do I manage tables?", answer: "NoteSpace features an interactive table editor where you can add rows/columns, edit cells inline, and even import CSV or JSON data directly." }
    ]
  },
  {
    id: 'ocr-tool',
    name: 'AI OCR Scanner',
    description: 'Extract text from images, screenshots and scanned documents with professional accuracy.',
    path: 'ocr-tool',
    category: 'Media',
    tags: ['ocr', 'text', 'extract', 'image', 'ai', 'text scanner', 'image to text', 'scan document'],
    inputType: ['image'],
    outputType: ['text'],
    icon: ScanText,
    type: 'heavy',
    component: lazy(() => import('./ocr-tool')),
    faqIcon: ScanText,
    faq: [
      { question: "Which languages are supported?", answer: "We support over 10 languages including English, Spanish, French, German, Chinese, Japanese, Hindi, and Arabic." },
      { question: "Is my image uploaded to a server?", answer: "No, all OCR processing happens locally in your browser using Tesseract.js WASM. Your data never leaves your device." },
      { question: "Can it scan handwriting?", answer: "It works best with printed text. While it can attempt handwriting, accuracy may vary significantly depending on legibility." }
    ]
  },
  {
    id: 'speech-to-text',
    name: 'Speech to Text',
    description: 'Convert audio and video files into accurate text locally using Whisper AI.',
    path: 'speech-to-text',
    category: 'Media',
    tags: ['speech', 'audio', 'transcribe', 'whisper', 'ai', 'voice to text', 'audio scanner'],
    inputType: ['any'],
    outputType: ['text'],
    icon: Mic,
    type: 'heavy',
    component: lazy(() => import('./speech-to-text')),
    faqIcon: Mic,
    faq: [
      { question: "How does the transcription work?", answer: "We use OpenAI's Whisper model running locally via Transformers.js and WASM. It can even use your GPU (WebGPU) for faster processing." },
      { question: "What audio formats are supported?", answer: "You can upload almost any audio or video format, including MP3, WAV, M4A, OGG, and MP4." },
      { question: "Is there a file size limit?", answer: "For the best experience in the browser, we recommend files under 50MB. Larger files may cause the browser to become unresponsive during processing." }
    ]
  },
  {
    id: 'mp4-to-hls',
    name: 'MP4 to HLS Converter',
    description: 'Convert MP4 videos into HLS (.ts and .m3u8) format locally and test playback instantly.',
    path: 'mp4-to-hls',
    category: 'Media',
    tags: ['video', 'hls', 'm3u8', 'mp4', 'stream', 'ffmpeg', 'convert video', 'hls player'],
    inputType: ['any'],
    outputType: ['any'],
    icon: Film,
    type: 'heavy',
    component: lazy(() => import('./mp4-to-hls/index')),
    faqIcon: Film,
    faq: [
      { question: "Is my video uploaded for processing?", answer: "No, all transcoding is driven by WebAssembly directly in your browser. Large files under 100MB process offline ensuring complete privacy." },
      { question: "What is HLS?", answer: "HTTP Live Streaming (HLS) breaks video into smaller segments (chunks), which allows players to buffer faster and adapt to changing network speeds." },
      { question: "How do I play the generated folder?", answer: "Simply drag and drop the extracted folder back into the Player section. We'll automatically wire the local segments to our embedded HLS player." }
    ]
  },
];
