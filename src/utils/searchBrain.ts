/*
 * The language model behind the tool search: text in, "how close is this to each tool" out.
 * It runs in search.worker.ts; this part has no browser APIs, so the tests run the same code in Node.
 */
import type { InferenceSession, Tensor } from 'onnxruntime-common';

/** The bits of ONNX Runtime it needs, passed in because browser and Node use different builds. */
export interface Runtime {
  session: Pick<InferenceSession, 'run' | 'inputNames' | 'outputNames'>;
  tensor: (data: BigInt64Array, dims: number[]) => Tensor;
}

export interface SearchBrain {
  /** Real words the model knows, so they aren't taken for typing mistakes. */
  words: string[];
  /** For each text, how close it is to every tool (about 0.3 = unrelated, 1 = the same). */
  read: (texts: string[]) => Promise<number[][]>;
}

const CLS = 101;
const SEP = 102;
const UNKNOWN = 100;
const MAX_PIECES = 48;
const BATCH = 16;

/** BERT's word pieces: the longest known beginning of a word, then the longest known continuation, and so on. */
export const makeTokenizer = (vocab: string) => {
  const ids = new Map(vocab.split('\n').map((p, i) => [p, i]));
  return (text: string): number[] => {
    const out = [CLS];
    for (const word of text.toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '').match(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) ?? []) {
      const pieces: number[] = [];
      for (let i = 0; i < word.length; ) {
        let j = Math.min(word.length, i + 24);
        while (j > i && !ids.has((i ? '##' : '') + word.slice(i, j))) j--;
        if (j === i) {
          pieces.splice(0, pieces.length, UNKNOWN);
          break;
        }
        pieces.push(ids.get((i ? '##' : '') + word.slice(i, j))!);
        i = j;
      }
      out.push(...pieces);
      if (out.length >= MAX_PIECES) break;
    }
    return [...out.slice(0, MAX_PIECES), SEP];
  };
};

/** `tools`: for each tool, the phrases that say what it is for. */
export const makeBrain = async (vocab: string, tools: string[][], { session, tensor }: Runtime): Promise<SearchBrain> => {
  const tokenize = makeTokenizer(vocab);

  /** One unit vector per text. */
  const embed = async (texts: string[]): Promise<Float32Array[]> => {
    const all = texts.map((text, i) => ({ i, ids: tokenize(text) })).sort((a, b) => a.ids.length - b.ids.length);
    const out: Float32Array[] = new Array(texts.length);
    // similar lengths together, so little time goes into padding
    for (let at = 0; at < all.length; at += BATCH) {
      const batch = all.slice(at, at + BATCH);
      const width = batch[batch.length - 1].ids.length;
      const dims = [batch.length, width];
      const ids = new BigInt64Array(batch.length * width);
      const mask = new BigInt64Array(ids.length);
      batch.forEach((b, r) =>
        b.ids.forEach((id, c) => {
          ids[r * width + c] = BigInt(id);
          mask[r * width + c] = BigInt(1);
        }),
      );
      const feeds: Record<string, Tensor> = { input_ids: tensor(ids, dims), attention_mask: tensor(mask, dims), token_type_ids: tensor(new BigInt64Array(ids.length), dims) };
      const result = (await session.run(feeds))[session.outputNames[0]];
      const data = result.data as Float32Array;
      const size = result.dims[2];
      batch.forEach((b, r) => {
        const v = new Float32Array(size);
        for (let c = 0; c < b.ids.length; c++) for (let d = 0, k = (r * width + c) * size; d < size; d++, k++) v[d] += data[k];
        const length = Math.hypot(...v) || 1;
        out[b.i] = v.map((x) => x / length);
      });
    }
    return out;
  };

  const flat = await embed(tools.flat());
  let start = 0;
  const known = tools.map((phrases) => flat.slice(start, (start += phrases.length)));

  return {
    words: vocab.split('\n').filter((w) => /^[a-z]{4,}$/.test(w)),
    read: async (texts) =>
      (await embed(texts)).map((v) =>
        known.map((phrases) => {
          // the best phrase, steadied by the next two
          const [a = 0, b = 0, c = 0] = phrases.map((p) => p.reduce((s, x, d) => s + x * v[d], 0)).sort((x, y) => y - x);
          return 0.7 * a + 0.1 * (a + b + c);
        }),
      ),
  };
};
