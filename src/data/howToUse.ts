/*
 * "How to use" steps for every tool page, in plain English.
 * Each step names a small scene (see HowToUse.tsx) and the words to show in it,
 * so the pictures read as this tool's own steps.
 */

export type StepScene = 'type' | 'paste' | 'upload' | 'pick' | 'run' | 'result' | 'copy' | 'download' | 'share';

export interface HowToStep {
  title: string;
  scene: StepScene;
  /** Text shown inside the scene: a file name, button label, sample input or result. */
  label?: string;
  /** Choices shown in a 'pick' scene; the first one is shown selected. */
  options?: string[];
}

type Steps = [HowToStep, HowToStep, HowToStep];

export const HOW_TO_USE: Record<string, Steps> = {
  'color-palette': [
    { title: 'Pick a style, a mood or add a photo', scene: 'pick', options: ['Pastel', 'Triad', 'Nature', 'Photo'] },
    { title: 'Generate, lock and edit the colours you like', scene: 'run', label: 'Generate' },
    { title: 'Recolour a photo, or copy CSS and tokens', scene: 'copy', label: '--color-primary' },
  ],
  'pipeline-builder': [
    { title: 'Add the tools you need', scene: 'pick', options: ['JSON', 'Base64', 'Hash', 'Slug'] },
    { title: 'Connect them and run', scene: 'run', label: 'Run' },
    { title: 'Get the final result', scene: 'result', label: 'All steps done' },
  ],
  'json-formatter': [
    { title: 'Paste or drop your JSON', scene: 'paste', label: '{"name":"Ada"}' },
    { title: 'Fix errors, format, or pick a view', scene: 'pick', options: ['Tree', 'Table', 'Graph', 'Formatted'] },
    { title: 'Copy or download it', scene: 'copy', label: '{ "name": "Ada" }' },
  ],
  'json-viewer': [
    { title: 'Open a JSON file', scene: 'upload', label: 'orders.json' },
    { title: 'Browse it as a tree, table or graph', scene: 'pick', options: ['Tree', 'Table', 'Graph', 'Formatted'] },
    { title: 'Copy a path or export the graph', scene: 'copy', label: '$.items[0].price' },
  ],
  'json-compare': [
    { title: 'Paste two JSON documents', scene: 'paste', label: '{"v":1} vs {"v":2}' },
    { title: 'Choose how lists are matched', scene: 'pick', options: ['By position', 'By key', 'Any order'] },
    { title: 'See every change, or make a patch', scene: 'result', label: 'changed /v: 1 → 2' },
  ],
  'json-schema': [
    { title: 'Paste an example or a schema', scene: 'paste', label: '{"id": 1}' },
    { title: 'Create, validate or make samples', scene: 'pick', options: ['Create', 'Validate', 'Sample', 'Compare'] },
    { title: 'Copy the schema or the report', scene: 'copy', label: '"type": "object"' },
  ],
  'json-query': [
    { title: 'Paste your JSON', scene: 'paste', label: '{"items":[…]}' },
    { title: 'Pick a query language and run', scene: 'pick', options: ['JSONPath', 'JMESPath', 'JSONata', 'SQL'] },
    { title: 'Export the matches', scene: 'download', label: 'query-result.csv' },
  ],
  'json-to-code': [
    { title: 'Paste an example of your data', scene: 'paste', label: '{"id": 1, "name": "Ada"}' },
    { title: 'Pick a language', scene: 'pick', options: ['TypeScript', 'Go', 'Python', 'Kotlin'] },
    { title: 'Copy the types', scene: 'copy', label: 'interface Root {' },
  ],
  'json-transform': [
    { title: 'Paste your JSON', scene: 'paste', label: '{"a":{"b":1}}' },
    { title: 'Pick a step and preview it', scene: 'pick', options: ['Flatten', 'Mask', 'Rename', 'Dedupe'] },
    { title: 'Apply it, or undo', scene: 'result', label: '{"a.b": 1}' },
  ],
  'json-converter': [
    { title: 'Paste JSON or open a file', scene: 'paste', label: '[{"id":1}]' },
    { title: 'Pick the format', scene: 'pick', options: ['YAML', 'CSV', 'XML', 'Excel'] },
    { title: 'Download the result', scene: 'download', label: 'converted.yaml' },
  ],
  'xml-formatter': [
    { title: 'Paste or drop XML', scene: 'paste', label: '<book id="1">…' },
    { title: 'Format, validate or query it', scene: 'pick', options: ['Format', 'XSD', 'XPath', 'SOAP'] },
    { title: 'Copy or download it', scene: 'copy', label: '<book id="1">' },
  ],
  'yaml-formatter': [
    { title: 'Paste or drop YAML', scene: 'paste', label: 'services:' },
    { title: 'Format it or check the config', scene: 'pick', options: ['Format', 'Sort keys', 'Kubernetes', 'Compose'] },
    { title: 'Copy or download it', scene: 'copy', label: 'image: nginx' },
  ],
  'code-formatter': [
    { title: 'Pick a language', scene: 'pick', options: ['TypeScript', 'HTML', 'SQL', 'CSS'] },
    { title: 'Paste your code', scene: 'paste', label: 'const a=1' },
    { title: 'Copy the tidy version', scene: 'copy', label: 'const a = 1;' },
  ],
  'escape-unescape': [
    { title: 'Pick a format', scene: 'pick', options: ['JSON', 'HTML', 'SQL', 'Regex'] },
    { title: 'Type or paste text', scene: 'type', label: 'He said "hi"' },
    { title: 'Copy the escaped text', scene: 'copy', label: 'He said \\"hi\\"' },
  ],
  'encoder-decoder': [
    { title: 'Pick an encoding', scene: 'pick', options: ['Base64', 'URL', 'Hex', 'JWT'] },
    { title: 'Paste text to encode or decode', scene: 'paste', label: 'Hello' },
    { title: 'Copy the result', scene: 'copy', label: 'SGVsbG8=' },
  ],
  'password-generator': [
    { title: 'Pick a type, like Strong or OTP code', scene: 'pick', options: ['PIN', 'OTP code', 'Strong', 'Very strong'] },
    { title: 'Change length or characters', scene: 'run', label: 'New password' },
    { title: 'Copy it', scene: 'copy', label: 'Te9c8cR8EiVU' },
  ],
  'text-to-slug': [
    { title: 'Type a title, or one per line', scene: 'type', label: 'My First Blog Post' },
    { title: 'Pick a separator and length', scene: 'pick', options: ['dash -', 'under _', 'dot .', 'none'] },
    { title: 'Copy or download the slugs', scene: 'copy', label: 'my-first-blog-post' },
  ],
  'base64-encoder': [
    { title: 'Paste text, Base64 or a JWT', scene: 'paste', label: 'eyJhbGciOiJIUzI1…' },
    { title: 'We detect the type for you', scene: 'result', label: 'JWT found' },
    { title: 'Copy the decoded result', scene: 'copy', label: '{ "sub": "123" }' },
  ],
  'qr-generator': [
    { title: 'Add a link, WiFi or contact', scene: 'paste', label: 'https://example.com' },
    { title: 'Pick a style, colours and logo', scene: 'pick', options: ['Studio', 'Soft dots', 'Sunset', 'Classic'] },
    { title: 'Download PNG, SVG or PDF', scene: 'download', label: 'qr-code-1024.png' },
  ],
  'timestamp-converter': [
    { title: 'Paste a timestamp or a date', scene: 'paste', label: '1734300000' },
    { title: 'See it in every format and zone', scene: 'result', label: '15 Dec 2024, 22:00' },
    { title: 'Copy the one you need', scene: 'copy', label: '2024-12-15T22:00Z' },
  ],
  'unit-converter': [
    { title: 'Pick what to convert', scene: 'pick', options: ['Length', 'Mass', 'Temp', 'Speed'] },
    { title: 'Type in either box', scene: 'type', label: '12 km' },
    { title: 'See it in every unit', scene: 'result', label: '7.46 miles' },
  ],
  'bmi-calculator': [
    { title: 'Enter your height and weight', scene: 'type', label: '175 cm · 70 kg' },
    { title: 'Add age and how active you are', scene: 'pick', options: ['Sitting', 'Light', 'Active', 'Athlete'] },
    { title: 'See BMI, healthy weight and calories', scene: 'result', label: 'BMI 22.9 · Healthy' },
  ],
  'random-data': [
    { title: 'Pick a template or your own fields', scene: 'pick', options: ['Users', 'Products', 'Orders', 'Logs'] },
    { title: 'Set rows and country', scene: 'run', label: 'New data' },
    { title: 'Download as JSON, CSV, SQL or Excel', scene: 'download', label: 'users.csv' },
  ],
  'hash-generator': [
    { title: 'Type text or add a file', scene: 'type', label: 'hello' },
    { title: 'Pick hashes or add a secret key', scene: 'pick', options: ['SHA-256', 'MD5', 'CRC-32', 'HMAC'] },
    { title: 'Copy, verify or download', scene: 'copy', label: '2cf24dba5fb0a30e…' },
  ],
  'text-case-converter': [
    { title: 'Type, paste or upload your text', scene: 'paste', label: 'hello world' },
    { title: 'Pick a case', scene: 'pick', options: ['Title Case', 'UPPER', 'camelCase', 'snake_case'] },
    { title: 'Copy or download it', scene: 'copy', label: 'Hello World' },
  ],
  'word-counter': [
    { title: 'Type, paste or upload your text', scene: 'type', label: 'Once upon a time…' },
    { title: 'Pick a limit like an X post', scene: 'pick', options: ['X post', 'SMS', 'Meta description', 'Blog post'] },
    { title: 'Check keywords and reading ease', scene: 'result', label: '248 words · Easy' },
  ],
  'tinyurl-generator': [
    { title: 'Paste a long link', scene: 'paste', label: 'https://example.com/a/very/long…' },
    { title: 'Press Shorten', scene: 'run', label: 'Shorten' },
    { title: 'Copy the short link', scene: 'copy', label: 'tinyurl.com/ab12cd' },
  ],
  'image-to-gif': [
    { title: 'Add images, a video or a GIF', scene: 'upload', label: 'clip.mp4' },
    { title: 'Arrange frames and timing', scene: 'pick', options: ['Reorder', 'Speed', 'Ping-pong', 'Loop'] },
    { title: 'Download the GIF', scene: 'download', label: 'animation.gif' },
  ],
  'merge-pdf': [
    { title: 'Add PDFs or images', scene: 'upload', label: 'report.pdf' },
    { title: 'Drag pages into order', scene: 'pick', options: ['report.pdf', 'notes.pdf', 'cover.pdf', 'end.pdf'] },
    { title: 'Create, check and download', scene: 'download', label: 'merged.pdf' },
  ],
  'word-to-pdf': [
    { title: 'Add Word or other documents', scene: 'upload', label: 'report.docx' },
    { title: 'Choose page, numbers and extras', scene: 'pick', options: ['Page', 'Numbers', 'Cover'] },
    { title: 'Convert and download', scene: 'download', label: 'report.pdf' },
  ],
  'diff-checker': [
    { title: 'Paste or drop both versions', scene: 'paste', label: 'config.json' },
    { title: 'Pick a mode and what to ignore', scene: 'pick', options: ['Text', 'JSON', 'Excel', 'PDF'] },
    { title: 'Review the changes and download a report', scene: 'result', label: '3 changes' },
  ],
  'parquet-converter': [
    { title: 'Add files, paste data or open a link', scene: 'upload', label: 'orders.parquet' },
    { title: 'Check, clean and pick a format', scene: 'pick', options: ['CSV', 'JSON', 'Excel', 'Parquet'] },
    { title: 'Download, with every change listed', scene: 'download', label: 'orders.csv' },
  ],
  'compression-tool': [
    { title: 'Paste text or drop a file', scene: 'paste', label: '{"items":[…]}' },
    { title: 'Pick an algorithm or a workspace', scene: 'pick', options: ['Gzip', 'Brotli', 'Zstandard', 'Benchmark'] },
    { title: 'Copy or download the result', scene: 'copy', label: '91% smaller' },
  ],
  'data-visualizer': [
    { title: 'Add a CSV or JSON file', scene: 'upload', label: 'sales.csv' },
    { title: 'Pick a view', scene: 'pick', options: ['Bar', 'Table', 'Line', 'Pie'] },
    { title: 'Explore your data', scene: 'result', label: 'Chart ready' },
  ],
  'svg-tracer': [
    { title: 'Open, paste or drop an image', scene: 'upload', label: 'logo.png' },
    { title: 'Use the suggested mode or pick one', scene: 'pick', options: ['Logo', 'Signature', 'Centerline', 'Pixel art'] },
    { title: 'Compare, recolour and download', scene: 'download', label: 'logo.svg' },
  ],
  'image-filter': [
    { title: 'Add an image', scene: 'upload', label: 'photo.jpg' },
    { title: 'Pick a preset or stack filters as layers', scene: 'pick', options: ['Noir', 'Pencil sketch', 'Halftone', 'Soft skin'] },
    { title: 'Download it', scene: 'download', label: 'photo-filtered.png' },
  ],
  'pixel-art': [
    { title: 'Add a photo', scene: 'upload', label: 'photo.jpg' },
    { title: 'Pick pixel size and a palette', scene: 'pick', options: ['Handheld', '8-bit', 'Pastel', 'Studio'] },
    { title: 'Download your pixel art', scene: 'download', label: 'photo-pixel.png' },
  ],
  'pattern-generator': [
    { title: 'Pick one of 322 patterns', scene: 'pick', options: ['Seigaiha', 'Honeycomb', 'Triangles', 'Plaid'] },
    { title: 'Change colours and size, or press Inspire me', scene: 'run', label: 'Inspire me' },
    { title: 'Download PNG or SVG, or copy CSS', scene: 'download', label: 'seigaiha-waves-1600x1000.png' },
  ],
  'text-particle': [
    { title: 'Type your text', scene: 'type', label: 'Hello' },
    { title: 'Pick a style', scene: 'pick', options: ['Neon', 'Ember', 'Ink', 'Signal'] },
    { title: 'Play with it and save', scene: 'download', label: 'hello-particles.png' },
  ],
  'geo-art': [
    { title: 'Pick a style or press Surprise me', scene: 'pick', options: ['Bauhaus', 'Memphis', 'Kaleidoscope', 'Blueprint'] },
    { title: 'Shuffle, or click tiles to change them', scene: 'run', label: 'Shuffle' },
    { title: 'Download PNG or SVG', scene: 'download', label: 'geo-art-1200x1200.svg' },
  ],
  'text-background': [
    { title: 'Type your words', scene: 'type', label: 'FREETOOL' },
    { title: 'Pick a style, tilt and colours', scene: 'pick', options: ['Forest', 'Cyber', 'Retro', 'Minimal'] },
    { title: 'Download PNG or SVG', scene: 'download', label: 'freetool-background.png' },
  ],
  'live-particles': [
    { title: 'Pick a flow and colours', scene: 'pick', options: ['Flower', 'Vortex', 'Rain', 'Text'] },
    { title: 'Move your mouse to play', scene: 'result', label: 'Live' },
    { title: 'Save a picture or video', scene: 'download', label: 'particles.png' },
  ],
  'remove-background': [
    { title: 'Add a photo', scene: 'upload', label: 'photo.jpg' },
    { title: 'Press Remove background', scene: 'run', label: 'Remove background' },
    { title: 'Add a new background and download', scene: 'download', label: 'photo-design.jpg' },
  ],
  'file-share': [
    { title: 'Add a file', scene: 'upload', label: 'video.mp4' },
    { title: 'Get a link to share', scene: 'share', label: 'freetool.shop/f/ab12' },
    { title: 'It deletes itself in 2 days', scene: 'result', label: 'Expires in 2 days' },
  ],
  'image-compressor': [
    { title: 'Add an image', scene: 'upload', label: 'photo.jpg' },
    { title: 'Pick a target size', scene: 'pick', options: ['500 KB', '100 KB', '1 MB', 'Web'] },
    { title: 'Download the smaller file', scene: 'download', label: 'photo-small.jpg' },
  ],
  'js-compiler': [
    { title: 'Write your code', scene: 'type', label: "console.log('hi')" },
    { title: 'Press Run', scene: 'run', label: 'Run' },
    { title: 'See the output', scene: 'result', label: 'hi' },
  ],
  'sql-playground': [
    { title: 'Write a query', scene: 'type', label: 'SELECT * FROM users' },
    { title: 'Press Run', scene: 'run', label: 'Run' },
    { title: 'See the rows', scene: 'result', label: '3 rows' },
  ],
  'curl-converter': [
    { title: 'Paste a cURL command', scene: 'paste', label: 'curl https://api.example…' },
    { title: 'Pick a language or library', scene: 'pick', options: ['Python', 'JS', 'Go', 'PHP'] },
    { title: 'Copy the code', scene: 'copy', label: 'requests.get(url)' },
  ],
  'notes-app': [
    { title: 'Start writing', scene: 'type', label: 'Meeting notes' },
    { title: 'Add blocks', scene: 'pick', options: ['Heading', 'List', 'To-do', 'Quote'] },
    { title: 'It saves by itself', scene: 'result', label: 'Saved' },
  ],
  'ocr-tool': [
    { title: 'Add an image with text', scene: 'upload', label: 'receipt.jpg' },
    { title: 'Press Scan', scene: 'run', label: 'Scan' },
    { title: 'Copy the text', scene: 'copy', label: 'Total: ₹450' },
  ],
  'speech-to-text': [
    { title: 'Add audio or video', scene: 'upload', label: 'meeting.mp3' },
    { title: 'Pick a language', scene: 'pick', options: ['Auto', 'English', 'Hindi', 'Spanish'] },
    { title: 'Copy the text', scene: 'copy', label: 'Welcome everyone…' },
  ],
  'mp4-to-hls': [
    { title: 'Add an MP4 video', scene: 'upload', label: 'video.mp4' },
    { title: 'Press Convert', scene: 'run', label: 'Convert' },
    { title: 'Download the stream', scene: 'download', label: 'playlist.m3u8' },
  ],
};
