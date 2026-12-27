import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toolRegistry } from '../../tools/toolRegistry';
import { SEARCH_INTENTS } from '../../data/searchIntents';
import * as ort from 'onnxruntime-node';
import { editDistance, searchTools as search, toolPhrases, type SearchAi, type SearchOutcome } from '../search';
import { makeBrain, makeTokenizer } from '../searchBrain';

// the model file the site serves, run by the Node build of the same runtime
const vocab = readFileSync('public/ai/search-v1.txt', 'utf8');
const brain = await makeBrain(vocab, toolRegistry.map(toolPhrases), {
  session: await ort.InferenceSession.create('public/ai/search-v1.onnx'),
  tensor: (data, dims) => new ort.Tensor('int64', data, dims),
});
const real = new Set(brain.words);
const known = new Map<string, number[]>();
const model: SearchAi = { knows: (w) => real.has(w), near: (t) => known.get(t) ?? null };
/** Searches, lets the model read what it hasn't yet, and searches again, as useToolSearch does. */
const searchWith = async (q: string, ai: SearchAi | null): Promise<SearchOutcome> => {
  for (let round = 0; ; round++) {
    const outcome = search(q, toolRegistry, ai);
    if (!outcome.unread.length) return outcome;
    assert.ok(round < 5, `"${q}" never settles`);
    const near = await brain.read(outcome.unread);
    outcome.unread.forEach((t, i) => known.set(t, near[i]));
  }
};

// the same expectations hold before the AI model has loaded and after
for (const [mode, ai] of [
  ['plain', null],
  ['with AI', model],
] as const) {
  const find = (q: string) => searchWith(q, ai);

  const check = async (cases: [string, string][], n: number) => {
    const bad: string[] = [];
    for (const [q, id] of cases) {
      const got = (await find(q)).results.map((r) => r.tool.id);
      if (!got.slice(0, n).includes(id)) bad.push(`"${q}" → ${got.slice(0, 4).join(', ') || 'nothing'} (wanted ${id})`);
    }
    assert.deepEqual(bad, []);
  };

  test(`${mode}: every tool has phrases, and every phrase belongs to a tool`, async () => {
    assert.deepEqual(Object.keys(SEARCH_INTENTS).sort(), toolRegistry.map((t) => t.id).sort());
  });

  test(`${mode}: a tool is first for its own name`, async () =>
    check(
      toolRegistry.map((t) => [t.name, t.id]),
      1,
    ));

  test(`${mode}: spelling mistakes are corrected`, async () => {
    await check(
      [
        ['jsno formater', 'json-formatter'],
        ['pasword genrator', 'password-generator'],
        ['backgroud remvoer', 'remove-background'],
        ['compres imgae', 'image-compressor'],
        ['mrege pfd', 'merge-pdf'],
        ['qr cod genarator', 'qr-generator'],
        ['wrod to pdf', 'word-to-pdf'],
        ['speach to text', 'speech-to-text'],
        ['colr pallete', 'color-palette'],
        ['removebg', 'remove-background'],
        ['timestmap', 'timestamp-converter'],
        ['gson formater', 'json-formatter'],
      ],
      1,
    );
    assert.equal((await find('pasword genrator')).corrected, 'password generator');
    assert.equal((await find('mrege pfd')).corrected, 'merge pdf');
    assert.equal((await find('gson')).corrected, 'json');
    assert.equal((await find('i wnat a gif')).corrected, 'i want a gif');
  });

  test(`${mode}: correct words are left alone, also while typing`, async () => {
    for (const q of ['json', 'compress image', 'passw', 'backgr', 'convert excel to csv', 'colour palette', 'words in my article', 'invoice for my project', 'is this correct'])
      assert.equal((await find(q)).corrected, null, q);
  });

  // none of these sentences is in the phrase list
  test(`${mode}: a described task finds the tool`, async () =>
    check(
      [
        ['my picture is too heavy to send by email', 'image-compressor'],
        ['i want to combine three pdfs into a single one', 'merge-pdf'],
        ['how do i take the text out of a photo', 'ocr-tool'],
        ['i need to delete the background behind my product', 'remove-background'],
        ['i want to know how many words are in my article', 'word-counter'],
        ['what is the difference between these two documents', 'diff-checker'],
        ['i have a voice recording and want it written as text', 'speech-to-text'],
        ['i need a safe password for my bank account', 'password-generator'],
        ['make my long link shorter', 'tinyurl-generator'],
        ['i want customers to scan a code and open my menu', 'qr-generator'],
        ['need dummy customers to test my database', 'random-data'],
        ['i want to draw a bar graph from my csv', 'data-visualizer'],
        ['turn my cv into a pdf', 'word-to-pdf'],
        ['how much is 5 kilograms in pounds', 'unit-converter'],
        ['make a funny gif out of a clip', 'image-to-gif'],
        ['i want to send a large file to my friend', 'file-share'],
        ['is my weight healthy', 'bmi-calculator'],
        ['write everything in capital letters', 'text-case-converter'],
        ['i want to practise database queries', 'sql-playground'],
        ['somewhere to write my ideas and notes', 'notes-app'],
      ],
      1,
    ));

  test(`${mode}: described and misspelled at once`, async () =>
    check(
      [
        ['i wnat to remve backgroud from my foto', 'remove-background'],
        ['foto editr', 'image-filter'],
        ['make my pictuer smaler', 'image-compressor'],
        ['conbine pdf fils', 'merge-pdf'],
      ],
      1,
    ));

  test(`${mode}: direction matters in "a to b"`, async () =>
    check(
      [
        ['json to csv', 'json-converter'],
        ['csv to json', 'parquet-converter'],
        ['png to svg', 'svg-tracer'],
        ['word to pdf', 'word-to-pdf'],
      ],
      2,
    ));

  test(`${mode}: results appear while typing`, async () =>
    check(
      [
        ['com', 'image-compressor'],
        ['pas', 'password-generator'],
        ['qr', 'qr-generator'],
        ['bas', 'base64-encoder'],
      ],
      5,
    ));

  test(`${mode}: nonsense finds nothing; symbols and long input are safe`, async () => {
    assert.equal((await find('zzxqv wkkjp')).results.length, 0);
    assert.equal((await find('')).results.length, toolRegistry.length);
    for (const q of ['c++ (.*)[', '<script>', '🙂', 'a'.repeat(5000), 'json '.repeat(2000), 'constructor __proto__']) await assert.doesNotReject(() => find(q));
  });

  test(`${mode}: edit distance counts a swap as one mistake`, async () => {
    assert.equal(editDistance('jsno', 'json', 2), 1);
    assert.equal(editDistance('pasword', 'password', 2), 1);
    assert.equal(editDistance('abc', 'xyz', 1), 2);
  });

  test(`${mode}: fast enough to run on every key press`, async () => {
    await find('warm up');
    const t = performance.now();
    for (let i = 0; i < 50; i++) await find('i wnat to remve the backgroud from my pictuer');
    const ms = (performance.now() - t) / 50;
    assert.ok(ms < 16, `${ms.toFixed(1)} ms per search`);
  });
}

test('AI: words are split the way the model was trained', () => {
  const tokenize = makeTokenizer(vocab);
  const pieces = vocab.split('\n');
  const split = (t: string) =>
    tokenize(t)
      .map((i) => pieces[i])
      .join(' ');
  assert.equal(split('Compress my JPEGs!'), '[CLS] com ##press my jp ##eg ##s ! [SEP]');
  assert.equal(split('café 日'), '[CLS] cafe 日 [SEP]');
  assert.ok(tokenize('word '.repeat(900)).length < 60);
});

test('AI: real words are not "corrected", mistakes are', () => {
  assert.ok(real.has('kitchen') && real.has('recipe') && !real.has('pasword') && !real.has('gson'));
});

// sentences that avoid the words the tools use about themselves
test('AI: understands other words for the task', async () => {
  const cases: [string, string][] = [
    ['login credentials hackers cannot crack', 'password-generator'],
    ['is my tweet too long', 'word-counter'],
    ['minecraft style avatar', 'pixel-art'],
    ['type out what the lecturer said', 'speech-to-text'],
    ['isolate the product so it floats on nothing', 'remove-background'],
    ['should i lose weight', 'bmi-calculator'],
    ['bogus email addresses for trying my signup form', 'random-data'],
  ];
  const bad: string[] = [];
  for (const [q, id] of cases) if ((await searchWith(q, model)).results[0]?.tool.id !== id) bad.push(q);
  assert.deepEqual(bad, []);
  for (const q of ['kitchen recipe', 'translate to hindi', 'weather tomorrow', 'hello']) assert.equal((await searchWith(q, model)).results.length, 0, q);
});
