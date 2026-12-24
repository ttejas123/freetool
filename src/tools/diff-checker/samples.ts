/* Sample inputs for each mode, so every comparison can be tried with one click. */
import { SAMPLE_A, SAMPLE_B } from './utils';
import type { Mode } from '@/lib/compare/detect';

export interface Sample {
  a: string;
  b: string;
  base?: string;
  nameA: string;
  nameB: string;
}

const CODE_A = `import { readFile } from 'node:fs/promises';
import path from 'node:path';

// Loads the settings file
export async function loadConfig(file) {
  const text = await readFile(file, 'utf8');
  return JSON.parse(text);
}

export function total(items) {
  let sum = 0;
  for (const i of items) sum += i.price;
  return sum;
}

export class Cart {
  constructor() {
    this.items = [];
  }
  add(item) {
    this.items.push(item);
  }
}
`;

const CODE_B = `import { readFile } from 'node:fs/promises';
import { z } from 'zod';

// Loads and checks the settings file
export async function loadConfig(file, schema) {
  const text = await readFile(file, 'utf8');
  return schema.parse(JSON.parse(text));
}

export function total(items, tax = 0) {
  let sum = 0;
  for (const i of items) sum += i.price * i.qty;
  return sum * (1 + tax);
}

export class Cart {
  constructor() {
    this.items = [];
  }
  add(item) {
    this.items.push({ qty: 1, ...item });
  }
  clear() {
    this.items = [];
  }
}
`;

const JSON_A = `{
  "name": "shop-api",
  "version": "1.4.0",
  "port": 8080,
  "features": { "search": true, "beta": false },
  "auth": { "provider": "local", "tokenTtl": 3600 },
  "users": [
    { "id": 1, "name": "Asha", "role": "admin" },
    { "id": 2, "name": "Ben", "role": "editor" }
  ],
  "legacy": true
}`;

const JSON_B = `{
  "name": "shop-api",
  "version": "1.5.0",
  "port": "8443",
  "features": { "beta": true, "search": true, "export": true },
  "auth": { "provider": "oauth", "tokenTtl": 900 },
  "users": [
    { "id": 2, "name": "Ben", "role": "admin" },
    { "id": 1, "name": "Asha", "role": "admin" },
    { "id": 3, "name": "Chen", "role": "viewer" }
  ]
}`;

const XML_A = `<?xml version="1.0" encoding="UTF-8"?>
<catalog xmlns="urn:shop">
  <book id="b1" lang="en">
    <title>Learning XML</title>
    <price currency="USD">29.99</price>
  </book>
  <book id="b2" lang="en">
    <title>Data at Rest</title>
    <price currency="USD">19.00</price>
  </book>
</catalog>`;

const XML_B = `<?xml version="1.0" encoding="UTF-8"?>
<catalog xmlns="urn:shop">
  <book lang="en" id="b1">
    <title>Learning XML, 2nd edition</title>
    <price currency="EUR">27.50</price>
  </book>
  <book id="b3" lang="fr">
    <title>Les données</title>
    <price currency="EUR">22.00</price>
  </book>
</catalog>`;

const YAML_A = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  namespace: shop
spec:
  replicas: 2
  template:
    spec:
      containers:
        - name: web
          image: shop/web:1.4.0
          ports:
            - containerPort: 8080
          env:
            - name: LOG_LEVEL
              value: info
---
apiVersion: v1
kind: Service
metadata:
  name: web
  namespace: shop
spec:
  ports:
    - port: 80
      targetPort: 8080
`;

const YAML_B = `apiVersion: v1
kind: Service
metadata:
  name: web
  namespace: shop
spec:
  ports:
    - port: 443
      targetPort: 8443
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  namespace: shop
spec:
  replicas: 4
  template:
    spec:
      containers:
        - name: web
          image: shop/web:1.5.0
          ports:
            - containerPort: 8443
          env:
            - name: LOG_LEVEL
              value: debug
            - name: ALLOWED_ORIGINS
              value: "*"
`;

const CSV_A = `id,product,price,stock,updated
1001,Flat white,180,40,2024-03-01
1002,Cold brew,200,25,2024-03-01
1003,Masala chai,90,60,2024-03-01
1004,Croissant,120,18,2024-03-01
1005,Banana bread,140,10,2024-03-01
`;

const CSV_B = `id,product,price,stock,updated
1001,Flat white,180,35,2024-03-08
1003,Masala chai,95,60,2024-03-08
1002,Cold brew,220,25,2024-03-08
1005,Banana bread,140,10,2024-03-08
1006,Iced latte,210,30,2024-03-08
`;

const HTML_A = `<!doctype html>
<html lang="en">
<head>
  <title>Freetool Coffee</title>
  <meta name="description" content="Fresh coffee every day.">
  <meta property="og:title" content="Freetool Coffee">
</head>
<body>
  <header class="top dark"><h1>Freetool Coffee</h1></header>
  <main>
    <img src="/img/cup.jpg" alt="A cup of coffee">
    <p>Open every day from <b>8am</b>.</p>
    <a href="/menu">See the menu</a>
  </main>
</body>
</html>`;

const HTML_B = `<!doctype html>
<html lang="en">
<head>
  <title>Freetool Coffee — Fresh every day</title>
  <meta name="description" content="Fresh coffee and pastries every day.">
  <meta property="og:title" content="Freetool Coffee">
  <link rel="canonical" href="https://example.com/">
</head>
<body>
  <header class="dark top"><h1>Freetool Coffee</h1></header>
  <main>
    <img src="/img/cup-2.jpg">
    <p>Open every day from <b>7am</b>.</p>
    <a href="/menu-2024">See the menu</a>
    <button type="button">Order now</button>
  </main>
</body>
</html>`;

const LOG_A = `2024-05-01 10:00:00.120 INFO  [main] Server started on port 8080
2024-05-01 10:00:01.004 INFO  [http-1] GET /api/products 200 34ms request_id=8f2a91c3
2024-05-01 10:00:01.540 INFO  [http-2] User 1042 signed in
2024-05-01 10:00:02.300 WARN  [db] Slow query took 1200 ms
2024-05-01 10:00:03.001 ERROR [http-3] Payment failed for order 991
    at charge (payments.js:10:5)
    at handle (api.js:44:2)
2024-05-01 10:00:04.770 INFO  [http-4] GET /api/products 200 29ms request_id=1c9de004
2024-05-01 10:00:05.100 INFO  [http-5] User 1043 signed in`;

const LOG_B = `2024-05-08 09:30:00.050 INFO  [main] Server started on port 8443
2024-05-08 09:30:01.210 INFO  [http-1] GET /api/products 200 31ms request_id=7b11aa20
2024-05-08 09:30:01.700 INFO  [http-2] User 2001 signed in
2024-05-08 09:30:03.020 ERROR [http-3] Payment failed for order 1002
    at charge (payments.js:12:5)
    at retry (api.js:50:2)
2024-05-08 09:30:03.500 ERROR [http-3] Payment failed for order 1003
    at charge (payments.js:12:5)
    at retry (api.js:50:2)
2024-05-08 09:30:04.100 ERROR [db] Database connection lost
2024-05-08 09:30:04.900 WARN  [http-4] Retrying request 3 of 5
2024-05-08 09:30:05.100 INFO  [http-5] User 2002 signed in`;

const MERGE_BASE = `# Shop settings
currency = INR
tax = 18
name = Freetool Coffee
delivery = 40
phone = 0123 456 789
open = 08:00
email = hello@example.com
close = 22:00
`;
const MERGE_LEFT = `# Shop settings
currency = INR
tax = 18
name = Freetool Coffee
delivery = 30
phone = 0123 456 789
open = 07:00
email = hello@example.com
close = 22:00
`;
const MERGE_RIGHT = `# Shop settings
currency = INR
tax = 12
name = Freetool Coffee
delivery = 50
phone = 0123 456 789
open = 08:00
email = hello@example.com
close = 23:00
`;

export const SAMPLES: Partial<Record<Mode, Sample>> = {
  text: { a: SAMPLE_A, b: SAMPLE_B, nameA: 'menu-old.txt', nameB: 'menu-new.txt' },
  code: { a: CODE_A, b: CODE_B, nameA: 'cart-old.js', nameB: 'cart.js' },
  json: { a: JSON_A, b: JSON_B, nameA: 'config-old.json', nameB: 'config.json' },
  xml: { a: XML_A, b: XML_B, nameA: 'catalog-old.xml', nameB: 'catalog.xml' },
  yaml: { a: YAML_A, b: YAML_B, nameA: 'deploy-old.yaml', nameB: 'deploy.yaml' },
  table: { a: CSV_A, b: CSV_B, nameA: 'stock-week1.csv', nameB: 'stock-week2.csv' },
  html: { a: HTML_A, b: HTML_B, nameA: 'index-old.html', nameB: 'index.html' },
  log: { a: LOG_A, b: LOG_B, nameA: 'app-monday.log', nameB: 'app-tuesday.log' },
  merge: { base: MERGE_BASE, a: MERGE_LEFT, b: MERGE_RIGHT, nameA: 'mine.conf', nameB: 'theirs.conf' },
  docx: {
    a: '# Service agreement\n\nThe fee is 100 dollars per month, paid in advance.\n\nEither side may end this agreement with 30 days notice.\n\n## Support\n\nSupport is available on weekdays.\n\n| Plan | Price |\n|---|---|\n| Basic | 100 |\n| Pro | 250 |\n',
    b: '# Service agreement\n\nThe fee is 120 dollars per month, paid in advance.\n\n## Support\n\nSupport is available **every day**, including weekends.\n\n| Plan | Price |\n|---|---|\n| Basic | 120 |\n| Pro | 250 |\n\nEither side may end this agreement with 30 days notice.\n',
    nameA: 'agreement-v1.md',
    nameB: 'agreement-v2.md',
  },
};
