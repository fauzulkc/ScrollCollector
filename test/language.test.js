/** When a prompt counts as one in another language. What Chrome really answers is a matter of test/browser/prompts.spec.js. */
import { describe, expect, it } from 'vitest';
import { isOtherThanEnglish } from '../panel/prompts/language.js';

/** Chrome's detector, for which a text is German when this says so. @param {(text: string) => boolean} isGerman */
const detector = (isGerman) => async (/** @type {string} */ text) => ({ isReliable: false, languages: [{ language: isGerman(text) ? 'de' : 'en', percentage: 100 }] });
const takesAllForGerman = detector(() => true);
const takesAllForEnglish = detector(() => false);

describe('a prompt in another language', () => {
  it.each(['घर से काम', 'удалённая работа', '远程工作', 'リモートワーク', '재택근무', 'العمل عن بعد', 'εργασία', 'learn 日本語'])('is known by its letters: %s', async (words) => {
    expect(await isOtherThanEnglish(words, takesAllForEnglish)).toBe(true);
  });

  it.each(['λ calculus for beginners', 'µTorrent alternatives', 'jobs in Łódź and Malmö', 'surfing in Hawaiʻi', '𝗯𝗼𝗹𝗱 letters', '3D printing 🎉 2026', ''])('is not seen in English with a strange letter: %s', async (words) => {
    expect(await isOtherThanEnglish(words, takesAllForEnglish)).toBe(false);
  });

  it('is one that is taken for it behind at least four of five English beginnings', async () => {
    const isTaken = async (/** @type {number} */ times) => {
      let asked = 0;
      return isOtherThanEnglish('gebrauchte fahrräder', detector(() => ++asked <= times));
    };
    expect(await Promise.all([0, 3, 4, 5].map(isTaken))).toEqual([false, false, true, true]);
    expect(await isOtherThanEnglish('gebrauchte fahrräder', async () => ({ isReliable: false, languages: [] }))).toBe(false);
  });

  it('is not seen in words too short to tell', async () => {
    expect(await isOtherThanEnglish('klimawandel 2026', takesAllForGerman)).toBe(false);
    expect(await isOtherThanEnglish('klimaforschung', takesAllForGerman)).toBe(true);
  });

  it('is not seen in English around a foreign name, nor in a name alone', async () => {
    const asChrome = detector((text) => /Bahn|von der|günstig|Räder/.test(text));
    expect(await isOtherThanEnglish('jobs at Deutsche Bahn', asChrome)).toBe(false);
    expect(await isOtherThanEnglish('news about Ursula von der Leyen', asChrome)).toBe(false);
    expect(await isOtherThanEnglish('Deutsche Bahn günstig fahren', asChrome)).toBe(true);
    // In German every noun looks like a name. The small words between them do not.
    expect(await isOtherThanEnglish('Räder für Kinder', asChrome)).toBe(true);
  });
});
