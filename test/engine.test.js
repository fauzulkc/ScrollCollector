/**
 * The bundled model: its vectors against the full-precision one (test/fixtures/reference/vectors.json), what it says
 * about texts it cannot read, and what a person is told when a file of the extension is missing or damaged.
 */
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import asc from 'assemblyscript/asc';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadEngine, READING } from '../lib/engine/engine.js';
import { MODEL } from '../lib/engine/model.js';
import { DIMENSIONS, similarity } from '../lib/engine/vectors.js';
import { CALIBRATION } from '../lib/matching/calibration.js';
import { TOPIC_LAYER } from '../lib/matching/topic-layer.js';
import reference from './fixtures/reference/vectors.json';

const ENCODER = 'lib/engine/encoder.wasm';
const sha256 = (/** @type {Uint8Array} */ bytes) => createHash('sha256').update(bytes).digest('hex');
/** @param {string} file */
const openFile = async (file) => new Response(await readFile(file));

/** @type {import('../lib/engine/engine.js').Engine} */
let engine;
/** @type {Int8Array[]} of the reference texts: the posts, then the prompts */
let vectors;

beforeAll(async () => {
  engine = await loadEngine(openFile);
  vectors = [...reference.posts.map(engine.readPost), ...reference.prompts.map(engine.readPrompt)].map(({ vector }) => vector);
});

describe('vectors', () => {
  it('mean what those of the full-precision model mean, for texts of 3 to 256 tokens', () => {
    const bytes = Buffer.from(reference.vectors, 'base64');
    const full = new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
    const cosines = vectors.map((vector, i) => cosine(vector, full.subarray(i * DIMENSIONS, (i + 1) * DIMENSIONS)));
    expect(cosines).toHaveLength(49);
    expect(Math.min(...cosines)).toBeGreaterThanOrEqual(0.99);
  });

  it('make any two texts as alike as the full-precision model finds them', () => {
    const differences = reference.similarities.flatMap((row, i) => row.map((expected, j) => Math.abs(similarity(vectors[i], vectors[j]) - expected)));
    expect(differences).toHaveLength(1176);
    expect(Math.max(...differences)).toBeLessThan(0.03);
  });

  it('are the same bytes every time and in every start of the worker, whatever was read before', { timeout: 30_000 }, async () => {
    const again = await loadEngine(openFile);
    for (const at of [33, 2, 38, 0, 33]) {
      expect(engine.readPost(reference.posts[at]).vector).toEqual(vectors[at]);
      expect(again.readPost(reference.posts[at]).vector).toEqual(vectors[at]);
    }
  });

  it('are the bytes this version stores: who changes them on purpose changes READING too, so that stored posts are read again', () => {
    expect({ READING, vectors: sha256(new Uint8Array(vectors.flatMap((vector) => [...vector]))) })
      .toEqual({ READING: `${MODEL.sha256} 2`, vectors: '8be59a9072791c6c85785ca4ff9bdad7a24b7b69ee6953ccb20e3bbc56e73f87' });
  });

  it('read the beginning of a long text and nothing after it', () => {
    const long = reference.posts.reduce((longest, text) => (text.length > longest.length ? text : longest));
    expect(engine.readPost(`${long} And now something completely different: penguins.`)).toEqual(engine.readPost(long));
  });

  it('read letters in fancy fonts, which posts use for emphasis, as the plain letters they stand for', () => {
    const plain = engine.readPost('We are hiring a baker, start in March 2027');
    expect(engine.readPost('𝗪𝗲 𝗮𝗿𝗲 𝗵𝗶𝗿𝗶𝗻𝗴 a baker, start in March 𝟮𝟬𝟮𝟳')).toEqual(plain);
    expect(engine.readPost('𝑊𝑒 𝑎𝑟𝑒 ℎ𝑖𝑟𝑖𝑛𝑔 a baker, start in 𝓜𝓪𝓻𝓬𝓱 2027')).toEqual(plain);
    expect(engine.readPost('Ｗｅ ａｒｅ ｈｉｒｉｎｇ a baker, start in March ２０２７')).toEqual(plain);
    expect(engine.readPrompt('𝗕𝗮𝗸𝗲𝗿𝘀 wanted')).toEqual(engine.readPrompt('Bakers wanted'));
    expect(engine.readPost('A new Acme™ oven')).toEqual(engine.readPost('A new acme™ oven'));
  });
});

describe('texts the model cannot say anything about', () => {
  it('is nothing to a post without words, so that no prompt matches it', () => {
    for (const text of ['', ' \n ', '😀😀 🎉', '14:30 — 100 %', '\u200b']) {
      expect(engine.readPost(text), text).toEqual({ vector: new Int8Array(DIMENSIONS), familiar: false });
    }
  });

  it('is nothing to a prompt without words, which would otherwise match every tenth post', () => {
    for (const text of ['', '!!!', '#', '...', '🍅']) {
      expect(engine.readPrompt(text), text).toEqual({ vector: new Int8Array(DIMENSIONS), familiar: false });
    }
  });

  it('is not to a prompt that is a number: that can be the name of a book or a flight', () => {
    expect(engine.readPrompt('1984').vector).not.toEqual(new Int8Array(DIMENSIONS));
  });

  it('knows which posts are written in a language it reads well', () => {
    for (const text of ['We are hiring two bakers for the new shop near the station.', 'Night trains are back 🎉 https://trains.example.com/night?from=lisbon #travel',
      'Our Kubernetes operator now restarts pods in parallel, see CHANGELOG.md', 'NVIDIA/garak\n\nthe LLM vulnerability scanner', 'Did Google just dethrone OpenAI and Anthropic?',
      'Verstappen wins at Suzuka! 🏁', 'PostgreSQL 18 Released', 'Firecracker vs. GVisor for AI Agent Sandboxes', '𝗣𝗼𝘀𝘁𝗴𝗿𝗲𝗦𝗤𝗟 18 Released']) {
      expect(engine.readPost(text).familiar, text).toBe(true);
    }
    for (const text of ['L’été dernier, nous avons planté des haricots près de la rivière.', 'Die neue Radspur in der Innenstadt ist seit Montag offen.',
      'El ayuntamiento abrió una biblioteca nueva junto al mercado.', 'Verstappen gewinnt in Suzuka', 'Grève SNCF ce mardi', 'Tesla senkt Preise erneut', 'Curso de Python gratis', 'আজ বিকেলে বাগানে বৃষ্টি হয়েছে।', '我們在花園裡種番茄。', 'Сегодня в саду шёл дождь.']) {
      expect(engine.readPost(text).familiar, text).toBe(false);
    }
  });

  it('trusts what it makes of a prompt in Latin letters, because names are foreign words too, and of no other script', () => {
    for (const text of ['Kubernetes, Terraform, Ansible', 'Shakib Al Hasan and Mushfiqur Rahim', 'Wärmepumpen Photovoltaikanlagen Solarthermie', '1984', 'λ calculus', 'Tesla 特斯拉']) {
      expect(engine.readPrompt(text).familiar, text).toBe(true);
    }
    for (const text of ['রান্না', 'বাগানে সবজি চাষের খবর', '足球', 'สูตรอาหาร', 'AI সম্পর্কে নতুন খবর']) expect(engine.readPrompt(text).familiar, text).toBe(false);
  });

  it('says of a prompt whether its vocabulary, which is English, knows one of the longer words', () => {
    for (const text of ['tiramisu recipe', 'Find me posts about remote work', 'hotels in München']) expect(engine.readPrompt(text).knowsLongWord, text).toBe(true);
    for (const text of ['receitas de bacalhau', 'posts about lediga jobb', 'la vie en rose', '1984']) expect(engine.readPrompt(text).knowsLongWord, text).toBe(false);
  });

  it('makes the same of a wish in whatever words somebody asks for it', () => {
    const plain = engine.readPrompt('night trains');
    for (const text of ['Find me posts about night trains.', '🚂 Night trains 🚂', '“Night trains”, etc.', '- 𝗡𝗶𝗴𝗵𝘁 𝘁𝗿𝗮𝗶𝗻𝘀']) expect(engine.readPrompt(text), text).toEqual(plain);
  });
});

describe('a file of the extension that is missing or damaged', () => {
  /** @param {string} broken @param {() => Response|Promise<Response>} answer */
  const loadWith = (broken, answer) => loadEngine(async (file) => (file === broken ? answer() : openFile(file)));
  const notFound = () => Promise.reject(new TypeError('Failed to fetch'));

  it('is named', async () => {
    await expect(loadWith(MODEL.file, notFound)).rejects.toThrow(`${MODEL.file} could not be opened`);
    await expect(loadWith(MODEL.file, () => new Response('Not found', { status: 404 }))).rejects.toThrow(`${MODEL.file} could not be opened`);
    await expect(loadWith(ENCODER, notFound)).rejects.toThrow(`${ENCODER} could not be opened`);
  });

  it('is not used when it was cut off or belongs to another version', async () => {
    const model = await readFile(MODEL.file);
    await expect(loadWith(MODEL.file, () => new Response(model.subarray(0, 1_000_000)))).rejects.toThrow('the model file is incomplete: 1000000 of 24091091 bytes');
    await expect(loadWith(MODEL.file, () => new Response(Buffer.concat([model, Buffer.from('x')])))).rejects.toThrow('the model file is longer than recorded');
    const encoder = await readFile(ENCODER);
    await expect(loadWith(ENCODER, () => new Response(encoder.subarray(0, 2000)))).rejects.toThrow(`${ENCODER} is damaged`);
  });
});

describe('files that belong together', () => {
  it('the model is the recorded one, and the match lines and topics were fitted for it', async () => {
    const model = await readFile(MODEL.file);
    expect({ bytes: model.length, sha256: sha256(model) }).toEqual({ bytes: MODEL.bytes, sha256: MODEL.sha256 });
    expect(CALIBRATION.model).toBe(MODEL.sha256);
    expect(TOPIC_LAYER.model).toBe(MODEL.sha256);
  });

  it('the encoder is what npm run engine makes of its source', async () => {
    const folder = await mkdtemp(path.join(tmpdir(), 'encoder-'));
    try {
      const target = path.join(folder, 'encoder.wasm');
      const command = JSON.parse(await readFile('package.json', 'utf8')).scripts.engine.split(' ').slice(1, -1);
      const { error, stderr } = await asc.main([...command, path.relative('.', target)]);
      expect(error, String(stderr)).toBe(null);
      expect((await readFile(target)).equals(await readFile(ENCODER))).toBe(true);
    } finally {
      await rm(folder, { recursive: true });
    }
  }, 60_000);
});

/** @param {Int8Array} a @param {Int16Array} b */
function cosine(a, b) {
  const product = (/** @type {ArrayLike<number>} */ x, /** @type {ArrayLike<number>} */ y) => {
    let sum = 0;
    for (let i = 0; i < DIMENSIONS; i++) sum += x[i] * y[i];
    return sum;
  };
  return product(a, b) / Math.sqrt(product(a, a) * product(b, b));
}
