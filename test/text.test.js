/** Small rules for texts: comparing, naming, shortening and finding words. */
import { describe, expect, it } from 'vitest';
import { foldText, hashText, MAXIMUM_TEXT, shorten, wordFinder } from '../lib/text.js';

describe('foldText', () => {
  it('makes texts equal that a reader would call the same', () => {
    expect(foldText('  We are\n\tHIRING ')).toBe('we are hiring');
    expect(foldText('𝗪𝗲 𝗮𝗿𝗲 𝗵𝗶𝗿𝗶𝗻𝗴')).toBe('we are hiring');
    expect(foldText('no\u00a0break')).toBe('no break');
    expect(foldText('cafe\u0301')).toBe(foldText('café'));
  });

  it('gives an empty text for nothing', () => {
    for (const nothing of ['', '   ', undefined, null]) expect(foldText(/** @type {any} */ (nothing))).toBe('');
  });
});

describe('hashText', () => {
  it('never changes: stored keys are made of it', () => {
    expect(hashText('')).toBe('wvjl67o803');
    expect(hashText('we are hiring')).toBe('1joihdidmb2');
    expect(hashText('বাগান 🍅')).toBe('1ns3vd964t5');
  });

  it('tells apart texts that differ in one character or in the order of words', () => {
    const texts = ['a', 'b', 'ab', 'ba', 'a b', 'post 1', 'post 2', ...Array.from({ length: 20_000 }, (_, i) => `the same words and number ${i}`)];
    expect(new Set(texts.map(hashText)).size).toBe(texts.length);
  });
});

describe('shorten', () => {
  it('leaves a text alone that fits', () => {
    expect(shorten('short')).toBe('short');
    const exact = 'x'.repeat(MAXIMUM_TEXT);
    expect(shorten(exact)).toBe(exact);
  });

  it('cuts between two words, shows that it did, and stays within the limit', () => {
    expect(shorten('a post about my gardens', 18)).toBe('a post about my…');
    const long = 'words '.repeat(1000);
    expect(shorten(long).length).toBeLessThanOrEqual(MAXIMUM_TEXT);
    expect(shorten(long)).toMatch(/words…$/);
  });

  it('cuts a text without spaces where it has to, but not through the middle of an emoji', () => {
    const cut = shorten('x'.repeat(MAXIMUM_TEXT + 1));
    expect(cut).toBe(`${'x'.repeat(MAXIMUM_TEXT - 1)}…`);
    for (const start of ['', 'x']) expect(shorten(`${start}${'🍅'.repeat(20)}`, 11)).toMatch(/^x?🍅+…$/u);
  });

  it('does nothing to a text that it has shortened before, so that an export can be restored unchanged', () => {
    for (const text of ['word '.repeat(2000), 'x'.repeat(9000), `${'x '.repeat(1998)}${'y'.repeat(900)}`]) expect(shorten(shorten(text))).toBe(shorten(text));
  });
});

describe('wordFinder', () => {
  /** @param {string} word @param {string} text */
  const finds = (word, text) => wordFinder([word])(text);

  it('finds whole words only', () => {
    expect(finds('ai', 'New AI tools')).toBe(true);
    expect(finds('ai', 'she said, on the train')).toBe(false);
    expect(finds('ai', '(ai), "AI" and #AI-powered things')).toBe(true);
    expect(finds('ai', 'my_ai_tool')).toBe(false);
    expect(finds('5g', 'a 5G mast')).toBe(true);
    expect(finds('5g', '15g of salt')).toBe(false);
  });

  it('finds a phrase, also across a line break', () => {
    expect(finds('machine learning', 'Machine\n  learning is fun')).toBe(true);
    expect(finds('machine learning', 'machine-learning')).toBe(false);
    expect(finds('machine learning', 'machine learnings')).toBe(false);
  });

  it('takes signs as they are', () => {
    expect(finds('c++', 'A C++ developer')).toBe(true);
    expect(finds('c++', 'C++20 is here')).toBe(true);
    expect(finds('c++', 'vitamin C')).toBe(false);
    expect(finds('#ad', 'Lovely shoes #ad')).toBe(true);
    expect(finds('#ad', '#advent')).toBe(false);
    expect(finds('.*', 'anything')).toBe(false);
    expect(finds('🎉', 'party🎉time')).toBe(true);
  });

  it('does not care how an apostrophe is written, or about characters nobody can see', () => {
    expect(finds("don't", 'I don’t know')).toBe(true);
    expect(finds('don’t', "I don't know")).toBe(true);
    expect(finds('crypto', 'cry\u200bpto news')).toBe(true);
    expect(finds('giveaway', 'give\u00adaway')).toBe(true);
    expect(finds('crypto', '𝗖𝗿𝘆𝗽𝘁𝗼 news')).toBe(true);
  });

  it('does not take the beginning of a Bengali word for the word', () => {
    expect(finds('কল', 'আজ কলা কিনেছি')).toBe(false);
    expect(finds('কলা', 'আজ কলা কিনেছি')).toBe(true);
  });

  it('finds words in scripts without spaces, and Latin words between their characters', () => {
    expect(finds('番茄', '我們在花園裡種番茄')).toBe(true);
    expect(finds('ai', '用AI工具寫作')).toBe(true);
    expect(finds('ai', '用xAI工具寫作')).toBe(false);
    expect(finds('สวัสดี', 'สวัสดีชาวโลก')).toBe(true);
  });

  it('finds any word of a list, and nothing when the list says nothing', () => {
    const find = wordFinder(['zebra', '', '  ', 'machine learning', '番茄']);
    expect([find('one zebra'), find('machine learning'), find('種番茄'), find('one horse'), find('')]).toEqual([true, true, true, false, false]);
    expect(wordFinder([])('anything')).toBe(false);
    expect(wordFinder(['', ' \u200b '])('anything')).toBe(false);
  });
});
