/* Example documents for trying the studio. */
export const SAMPLES: { name: string; text: string }[] = [
  {
    name: 'Shop order',
    text: `{
  "orderId": "A-10293",
  "createdAt": "2026-03-14T09:26:53Z",
  "customer": { "id": 9007199254740993, "name": "Ada Lovelace", "email": "ada@example.com", "vip": true },
  "items": [
    { "sku": "MUG-01", "name": "Coffee mug", "qty": 2, "price": 12.5, "tags": ["kitchen", "gift"] },
    { "sku": "TEA-07", "name": "Green tea", "qty": 1, "price": 8.99, "tags": [] },
    { "sku": "BAG-3", "name": "Tote bag", "qty": 1, "price": 19, "note": "Gift wrap" }
  ],
  "shipping": { "method": "express", "address": { "city": "London", "postcode": "NW1 6XE", "country": "GB" } },
  "discount": null,
  "total": 53.0
}`,
  },
  {
    name: 'API list',
    text: `[
  { "id": 1, "name": "Leanne Graham", "username": "Bret", "active": true, "score": 98.5, "address": { "city": "Gwenborough", "zipcode": "92998-3874" } },
  { "id": 2, "name": "Ervin Howell", "username": "Antonette", "active": false, "score": 71, "address": { "city": "Wisokyburgh", "zipcode": "90566-7771" } },
  { "id": 3, "name": "Clementine Bauch", "username": "Samantha", "active": true, "score": "88", "address": { "city": "McKenziehaven", "zipcode": null } },
  { "id": 4, "name": "Patricia Lebsack", "username": "Karianne", "active": true, "address": { "city": "South Elvis", "zipcode": "53919-4257" } }
]`,
  },
  {
    name: 'Config (JSONC)',
    text: `{
  // Service settings
  "name": "billing-api",
  "port": 8080,
  "features": {
    "retries": 3,
    "timeoutMs": 2500, // per request
  },
  "allowedOrigins": ["https://example.com", "https://admin.example.com"],
}`,
  },
  {
    name: 'Broken JSON',
    text: `{
  name: 'Widget',
  "price": 9.99,
  "tags": ["a", "b",],
  "inStock": True,
  "notes": None
  "dims": {"w": 10, "h": 20
}`,
  },
  {
    name: 'JSON Lines',
    text: `{"ts":"2026-01-01T10:00:00Z","level":"info","msg":"started","port":8080}
{"ts":"2026-01-01T10:00:02Z","level":"warn","msg":"slow query","ms":1840}
{"ts":"2026-01-01T10:00:05Z","level":"error","msg":"connection lost","retry":true}`,
  },
];
