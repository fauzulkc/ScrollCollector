/**
 * The model only understands a text through the ids it was trained with, so the tokenizer has to give exactly the
 * ids of the model's own (test/fixtures/reference/tokens.json). Its word counts tell English from other languages.
 */
import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { MODEL } from '../lib/engine/model.js';
import { createTokenizer } from '../lib/engine/tokenizer.js';
import reference from './fixtures/reference/tokens.json';

/** @type {ReturnType<typeof createTokenizer>} */
let tokenize;
/** @type {number} */
let end;

beforeAll(async () => {
  const model = await readFile(MODEL.file);
  const vocabulary = model.subarray(MODEL.vocabularyAt, MODEL.vocabularyAt + MODEL.vocabularyBytes).toString('utf8');
  tokenize = createTokenizer(vocabulary);
  end = vocabulary.split('\n').indexOf('[SEP]');
});

/** @param {string} text */
const ids = (text) => tokenize(text, MODEL.maximumTokens).ids;
/** @param {string} text */
const counts = (text) => {
  const { words, known } = tokenize(text, MODEL.maximumTokens);
  return { words, known };
};

describe('token ids', () => {
  it(`are those of the model's own tokenizer for ${reference.texts.length} texts of many kinds and languages`, () => {
    const different = reference.texts
      .map(([text, expected]) => ({ text, expected, ids: ids(/** @type {string} */ (text)) }))
      .filter((one) => JSON.stringify(one.ids) !== JSON.stringify(one.expected));
    expect(different).toEqual([]);
  });

  it('never exceed the limit, and a cut text ends like every other', () => {
    const text = 'one two three four five six seven eight nine ten';
    for (const limit of [2, 3, 7, 11, 12, 13]) {
      const cut = tokenize(text, limit).ids;
      expect(cut).toHaveLength(Math.min(limit, 12));
      expect(cut.at(-1)).toBe(end);
      expect(cut.slice(0, -1)).toEqual(ids(text).slice(0, cut.length - 1));
    }
  });

  it('ignore half an emoji, which is what is left of a text that a page cut in the middle of one', () => {
    expect(ids('good news \ud83d')).toEqual(ids('good news'));
    expect(ids('\ude80 good news')).toEqual(ids('good news'));
  });

  it('need a vocabulary with the special tokens', () => {
    expect(() => createTokenizer('one\ntwo\nthree')).toThrow('not a WordPiece vocabulary');
  });
});

describe('words the vocabulary knows', () => {
  it('counts words with a letter, not numbers, signs or emoji', () => {
    expect(counts('Two trains, 14 delays & no coffee! 🚆 2026')).toEqual({ words: 5, known: 5 });
    expect(counts('14:30 — 100 % … 🚆🚆 ①')).toEqual({ words: 0, known: 0 });
    expect(counts('')).toEqual({ words: 0, known: 0 });
  });

  it('knows a word that is one piece, whatever its accents and capitals', () => {
    expect(counts('CAFÉ Résumé house')).toEqual({ words: 3, known: 3 });
    expect(counts('greenhouses Kubernetes')).toEqual({ words: 2, known: 0 });
  });

  it('never calls a word in another script known, although the vocabulary holds many of its letters', () => {
    expect(counts('мир и дом')).toEqual({ words: 3, known: 0 });
    expect(counts('你好世界')).toEqual({ words: 4, known: 0 });
    expect(counts('আমার বাংলা')).toEqual({ words: 2, known: 0 });
  });

  it('counts only the part of a long text that the model reads', () => {
    const { words, known } = tokenize(`${'garden '.repeat(20)}${'Gartenzwerg '.repeat(200)}`, 22);
    expect({ words, known }).toEqual({ words: 21, known: 20 });
  });
});
