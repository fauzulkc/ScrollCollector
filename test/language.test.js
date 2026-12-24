/** Which language a prompt is in. What Chrome really answers is a matter of test/browser/prompts.spec.js. */
import { describe, expect, it } from 'vitest';
import { languageOf } from '../panel/prompts/language.js';

/** Chrome's detector, for which a text is German when this says so. @param {(text: string) => boolean} isGerman */
const detector = (isGerman) => async (/** @type {string} */ text) => ({ isReliable: false, languages: [{ language: isGerman(text) ? 'de' : 'en', percentage: 100 }] });
const takesAllForGerman = detector(() => true);
const takesAllForEnglish = detector(() => false);
/** Of words of which the model's vocabulary has none, or a longer one. @param {string} text @param {typeof chrome.i18n.detectLanguage} detect */
const ofUnknown = (text, detect) => languageOf({ text, knowsLongWord: false }, detect);
/** @param {string} text @param {typeof chrome.i18n.detectLanguage} detect */
const ofKnown = (text, detect) => languageOf({ text, knowsLongWord: true }, detect);

describe('a prompt in another language', () => {
  it.each(['घर से काम', 'удалённая работа', '远程工作', 'リモートワーク', '재택근무', 'العمل عن بعد', 'εργασία', 'learn 日本語'])('is known by its letters: %s', async (words) => {
    expect(await ofKnown(words, takesAllForEnglish)).toBe('other');
  });

  it.each(['λ calculus for beginners', 'µTorrent alternatives', 'jobs in Łódź and Malmö', 'surfing in Hawaiʻi', '𝗯𝗼𝗹𝗱 letters', '3D printing 🎉 2026'])('is not seen in English with a strange letter: %s', async (words) => {
    expect(await ofKnown(words, takesAllForEnglish)).toBe('english');
  });

  it('is one that is taken for it behind at least four of five English beginnings, and English one behind at least four', async () => {
    const taken = async (/** @type {number} */ times) => {
      let asked = 0;
      return ofUnknown('gebrauchte fahrräder', detector(() => ++asked <= times));
    };
    expect(await Promise.all([1, 2, 3, 4, 5].map(taken))).toEqual(['unclear', 'unclear', 'unclear', 'other', 'other']);
    const english = async (/** @type {number} */ times) => {
      let asked = 0;
      return ofKnown('used bicycles', detector(() => ++asked <= times));
    };
    expect(await Promise.all([0, 1, 2].map(english))).toEqual(['english', 'english', 'unclear']);
  });

  it('is not seen in words too short to tell', async () => {
    expect(await ofUnknown('klimapolitik 2026', takesAllForGerman)).toBe('unclear');
    expect(await ofUnknown('klimaforscher', takesAllForGerman)).toBe('other');
  });

  it('is not seen where the vocabulary of the model knows a longer word, unless a small one is foreign', async () => {
    expect(await ofKnown('tiramisu recipe', takesAllForGerman)).toBe('unclear');
    expect(await ofKnown('recettes de cuisine', takesAllForGerman)).toBe('other');
    expect(await ofUnknown('how to make tiramisu', takesAllForGerman), 'an English word is among them').toBe('unclear');
  });

  it('is not seen in English around a foreign name, nor in a name alone', async () => {
    const asChrome = detector((text) => /Bahn|von der|günstig|Räder/.test(text));
    expect(await ofUnknown('Berlin mit Deutsche Bahn', asChrome), 'in German every noun looks like a name, the small words between them do not').toBe('other');
    expect(await ofUnknown('Räder für Kinder', asChrome)).toBe('other');
    expect(await ofUnknown('tickets by Deutsche Bahn', asChrome)).toBe('unclear');
    expect(await ofUnknown('speeches by Ursula von der Leyen', asChrome)).toBe('unclear');
    expect(await ofUnknown('Ursula von der Leyen', asChrome)).toBe('unclear');
    expect(await ofKnown('hotels near Rio de Janeiro', takesAllForGerman), 'its small words belong to it').toBe('unclear');
  });

  it('is seen with a capital first letter as without one', async () => {
    const isFood = detector((text) => /bacalhau/i.test(text) && /receitas/i.test(text));
    for (const words of ['receitas de bacalhau', 'Receitas de bacalhau']) expect(await ofUnknown(words, isFood), words).toBe('other');
  });
});

describe('a prompt that is surely English', () => {
  it('has a longer word that the vocabulary knows', async () => {
    expect(await ofKnown('remote jobs no sales', takesAllForEnglish)).toBe('english');
    expect(await ofUnknown('futebol no brasil', takesAllForEnglish)).toBe('unclear');
  });
});
