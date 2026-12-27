/* Example inputs for the compression studio, generated deterministically (no network). */

const rng = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) >>> 0) >>> 8) / 16777216;

const json = () => {
  const r = rng(7);
  const names = ['Ada', 'Grace', 'Linus', 'Margaret', 'Ken', 'Barbara', 'Dennis', 'Frances'];
  const cities = ['Berlin', 'Lisbon', 'Toronto', 'Osaka', 'Nairobi', 'Lima'];
  return JSON.stringify(
    {
      page: 1,
      total: 120,
      users: Array.from({ length: 120 }, (_, i) => ({
        id: 1000 + i,
        name: `${names[Math.floor(r() * names.length)]} ${String.fromCharCode(65 + (i % 26))}.`,
        email: `user${1000 + i}@example.com`,
        active: r() > 0.3,
        city: cities[Math.floor(r() * cities.length)],
        score: Math.round(r() * 10000) / 100,
        tags: ['beta', 'pro', 'trial', 'staff'].filter(() => r() > 0.6),
        createdAt: new Date(Date.UTC(2025, Math.floor(r() * 12), 1 + Math.floor(r() * 28))).toISOString(),
      })),
    },
    null,
    2,
  );
};

const log = () => {
  const r = rng(11);
  const paths = ['/api/users', '/api/orders', '/health', '/static/app.js', '/login', '/api/search?q=shoes'];
  const codes = [200, 200, 200, 200, 304, 404, 500];
  return Array.from({ length: 800 }, (_, i) => {
    const t = new Date(Date.UTC(2026, 0, 15, 10, 0, i)).toISOString();
    const p = paths[Math.floor(r() * paths.length)];
    const c = codes[Math.floor(r() * codes.length)];
    return `${t} INFO  [http] 10.0.${Math.floor(r() * 4)}.${Math.floor(r() * 255)} "GET ${p} HTTP/1.1" ${c} ${Math.floor(r() * 9000)} ${Math.floor(r() * 200)}ms`;
  }).join('\n');
};

const csv = () => {
  const r = rng(5);
  const rows = ['date,region,product,units,price'];
  for (let i = 0; i < 600; i++) rows.push(`2026-0${1 + (i % 9)}-${String(1 + (i % 28)).padStart(2, '0')},${['North', 'South', 'East', 'West'][i % 4]},${['Widget', 'Gadget', 'Gizmo'][Math.floor(r() * 3)]},${Math.floor(r() * 90)},${(r() * 50 + 5).toFixed(2)}`);
  return rows.join('\n');
};

const html = () =>
  `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Product catalogue</title>
    <!-- styles are inlined for the demo -->
    <style>
      body { font-family: system-ui, sans-serif; margin: 0; }
      .card { border: 1px solid #ddd; border-radius: 8px; padding: 16px; }
    </style>
  </head>
  <body>
    <main>
${Array.from({ length: 40 }, (_, i) => `      <div class="card">\n        <h2>Product ${i + 1}</h2>\n        <p>A sturdy, reliable product for everyday use.</p>\n        <a href="/products/${i + 1}">View details</a>\n      </div>`).join('\n')}
    </main>
  </body>
</html>
`;

const random = () => {
  const r = rng(3);
  return Uint8Array.from({ length: 64 * 1024 }, () => Math.floor(r() * 256));
};

export interface Sample {
  id: string;
  name: string;
  file: string;
  make: () => string | Uint8Array;
  note: string;
}

export const SAMPLES: Sample[] = [
  { id: 'json', name: 'JSON API response', file: 'users.json', make: json, note: 'Typical API payload: repeated keys compress very well.' },
  { id: 'log', name: 'Server log', file: 'access.log', make: log, note: 'Lines share long prefixes; good for dictionary and level tests.' },
  { id: 'csv', name: 'CSV table', file: 'sales.csv', make: csv, note: 'Tabular text with a small vocabulary.' },
  { id: 'html', name: 'HTML page', file: 'catalogue.html', make: html, note: 'Markup with indentation; try minifying first.' },
  { id: 'random', name: 'Random bytes (64 KB)', file: 'random.bin', make: random, note: 'Incompressible: every algorithm makes it slightly bigger.' },
  { id: 'repeat', name: 'Highly repetitive text', file: 'repeat.txt', make: () => 'All work and no play. '.repeat(4000), note: 'Extreme ratios; also how decompression bombs are built.' },
];
