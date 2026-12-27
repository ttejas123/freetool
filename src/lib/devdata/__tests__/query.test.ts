/* JSONPath, Pointer, JMESPath, JSONata and SQL. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseValue } from '../json/parse';
import { runJsonPath } from '../query/jsonpath';
import { runQuery } from '../query/engines';
import { toPlain as plain, type Value } from '../value';
const toPlain = (v: Value, o: Parameters<typeof plain>[1] = {}) => plain(v, { protoObjects: true, ...o }) as any;

const store = parseValue(`{"store":{"book":[
 {"category":"reference","author":"Nigel Rees","title":"Sayings","price":8.95},
 {"category":"fiction","author":"Evelyn Waugh","title":"Sword","price":12.99},
 {"category":"fiction","author":"Herman Melville","title":"Moby Dick","isbn":"0-553-21311-3","price":8.99},
 {"category":"fiction","author":"J. R. R. Tolkien","title":"The Lord of the Rings","isbn":"0-395-19395-8","price":22.99}],
 "bicycle":{"color":"red","price":399}},"nodes":{"x":1},"id":12345678901234567890}`);

const vals = (q: string) => toPlain(runJsonPath(store, q).map((m) => m.value) as never) as unknown[];

test('JSONPath basics (RFC 9535 examples)', () => {
  assert.deepEqual(vals('$.store.book[*].author'), ['Nigel Rees', 'Evelyn Waugh', 'Herman Melville', 'J. R. R. Tolkien']);
  assert.equal(vals('$..author').length, 4);
  assert.equal(vals('$.store.*').length, 2);
  assert.equal(vals('$.store..price').length, 5);
  assert.deepEqual(vals('$..book[2].title'), ['Moby Dick']);
  assert.deepEqual(vals('$..book[-1].title'), ['The Lord of the Rings']);
  assert.deepEqual(vals('$..book[0,1].title'), ['Sayings', 'Sword']);
  assert.deepEqual(vals('$..book[:2].title'), ['Sayings', 'Sword']);
  assert.deepEqual(vals('$..book[::-1].price'), [22.99, 8.99, 12.99, 8.95]);
  assert.deepEqual(vals('$..book[?@.isbn].title'), ['Moby Dick', 'The Lord of the Rings']);
  assert.deepEqual(vals('$..book[?(@.price < 10)].title'), ['Sayings', 'Moby Dick']);
  assert.deepEqual(vals('$..book[?@.price > 10 && @.category == "fiction"].title'), ['Sword', 'The Lord of the Rings']);
  assert.deepEqual(vals("$..book[?match(@.author, 'H.*')].title"), ['Moby Dick']);
  assert.deepEqual(vals("$..book[?search(@.title, 'Lord')].price"), [22.99]);
  assert.deepEqual(vals('$..book[?length(@.title) > 8].title'), ['Moby Dick', 'The Lord of the Rings']);
  assert.deepEqual(vals('$..book[?!@.isbn].title'), ['Sayings', 'Sword']);
  assert.deepEqual(vals("$.store['bicycle'].color"), ['red']);
  assert.deepEqual(vals('$.nodes.x'), [1]);
  assert.equal(runJsonPath(store, '$.id')[0].value, 12345678901234567890n);
  assert.equal(runJsonPath(store, '$..book[1].title')[0].pointer, '/store/book/1/title');
  // shorthand without $
  assert.deepEqual(vals('store.bicycle.color'), ['red']);
});

test('JSONPath rejects bad input and runaway work', () => {
  assert.throws(() => runJsonPath(store, '$.store.book[?@.price = 1]'), /Use ==/);
  assert.throws(() => runJsonPath(store, '$..book[?nope(@.x)]'), /Unknown function/);
  assert.throws(() => runJsonPath(store, "$..book[?match(@.title, '(a+)+$')]"), /nested repeats/);
  const wide = parseValue(JSON.stringify(Array.from({ length: 3000 }, (_, i) => ({ i, c: [1, 2, 3] }))));
  assert.throws(() => runJsonPath(wide, '$..*', { maxResults: 1000 }), /More than/);
});

test('engines', async () => {
  const p = await runQuery('pointer', '/store/bicycle/color', store);
  assert.deepEqual(p.values, ['red']);
  const j = await runQuery('jmespath', 'store.book[?price > `10`].title', store);
  assert.deepEqual(toPlain(j.values[0]), ['Sword', 'The Lord of the Rings']);
  assert.ok(j.notes.some((n) => n.includes('rounded')));
  const a = await runQuery('jsonata', '$sum(store.book.price)', store);
  assert.equal(Math.round((a.values[0] as number) * 100), 5392);
  const shape = await runQuery('jsonata', 'store.book[price < 10].{"t": title}', store);
  assert.deepEqual(toPlain(shape.values[0]), [{ t: 'Sayings' }, { t: 'Moby Dick' }]);
  await assert.rejects(runQuery('jsonata', 'store.book[', store), /./);
  const s = await runQuery('sql', 'SELECT title, price FROM data WHERE price > 10 ORDER BY price DESC', parseValue(JSON.stringify((toPlain(store) as { store: { book: unknown[] } }).store.book)));
  assert.deepEqual(toPlain(s.values as never), [
    { title: 'The Lord of the Rings', price: 22.99 },
    { title: 'Sword', price: 12.99 },
  ]);
  const nested = await runQuery('sql', "SELECT json_extract(meta, '$.k') AS k, big FROM data", parseValue('[{"meta":{"k":"v"},"big":9223372036854775807}]'));
  assert.deepEqual(nested.values.map((v) => toPlain(v, { big: 'string' })), [{ k: 'v', big: '9223372036854775807' }]);
  await assert.rejects(runQuery('sql', 'SELEC nothing', parseValue('[{"a":1}]')), /syntax/);
});
