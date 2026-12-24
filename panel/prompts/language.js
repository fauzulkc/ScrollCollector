/**
 * Which language a prompt is in, for the hints below the editor. It decides nothing: matching has a rule of its own
 * (`familiar` in lib/engine/engine.js), which only looks at the letters of a prompt.
 *
 * Chrome's detector is made for whole pages: of short English prompts it takes two in three for another language. So
 * it is asked about the words behind some English ones, and the words themselves have to agree. Of 1,493 English prompts
 * 6 are still taken for another language then, 30 when they are typed without capitals, and 480 of 770 in other
 * languages with Latin letters are.
 */
import { useEffect, useState } from 'preact/hooks';
import { ENGLISH_WORD, FOREIGN_WORD } from '../../lib/engine/small-words.js';

const BEGINNINGS = ['when there is', 'then there was', 'should there be', 'more about the', 'we wrote about the'];
/** Behind so many of them the words have to be taken for another language, and for English behind all the others. */
const MOST = 4;
/** Fewer letters say too little, except in other scripts. */
const LEAST_LETTERS = 13;

/** Letters that English is never written in. One Greek letter is a sign ("λ calculus"), three are a word. */
const OTHER_SCRIPT = /[\p{L}--[\p{Script=Latin}\p{Script=Greek}\p{Script=Common}\p{Script=Inherited}]]|\p{Script=Greek}{3}/v;

/**
 * Words with a capital letter are a name, with the small ones between them: "news about Ursula von der Leyen". The first
 * word of a prompt often has one for no reason, so it needs another beside it.
 */
const NAME = "\\p{Lu}[\\p{L}\\p{M}\\p{N}'’-]*";
const MORE_OF_IT = `(?:(?: \\p{Ll}{1,3}){0,2} ${NAME})`;
const NAMES = new RegExp(`(?<=^\\s*)${NAME}${MORE_OF_IT}+|(?<=[^\\p{L}\\p{M}\\p{N}\\s]|\\S\\s+)(?<![\\p{L}\\p{M}\\p{N}])${NAME}${MORE_OF_IT}*`, 'gu');
/** In German every noun has a capital letter. Then one of these stands between them. */
const GERMAN = /(?<!\p{L})(?:für|über|und|mit|zum|zur|im|nach|aus|bei|gegen|ohne|auf|als|eine?|einen)(?!\p{L})/u;

/**
 * @param {{ text: string, knowsLongWord?: boolean }} reading
 * @param {typeof chrome.i18n.detectLanguage} detect
 * @returns {Promise<'other'|'english'|'unclear'>}
 */
export async function languageOf({ text, knowsLongWord }, detect) {
  /** Behind how many beginnings the words are taken for another language. @param {string} words */
  const timesTakenForAnother = async (words) => {
    const answers = await Promise.all(BEGINNINGS.map((beginning) => detect(`${beginning} ${words}`)));
    return answers.filter(({ languages: [first] }) => first && first.language !== 'en').length;
  };
  if (OTHER_SCRIPT.test(text)) return 'other';
  const times = await timesTakenForAnother(text);
  if (times <= BEGINNINGS.length - MOST) return knowsLongWord ? 'english' : 'unclear';
  const beside = text.replace(NAMES, '');
  // The vocabulary of the model is English, with many names in it: a longer word that it knows speaks for English.
  const hasForeignWords = !ENGLISH_WORD.test(text) && (!knowsLongWord || FOREIGN_WORD.test(beside));
  const letters = text.match(/\p{L}/gu) ?? [];
  if (times < MOST || letters.length < LEAST_LETTERS || !hasForeignWords) return 'unclear';
  return beside === text || GERMAN.test(text) || (await timesTakenForAnother(beside)) >= MOST ? 'other' : 'unclear';
}

/**
 * @param {import('../store.js').Store} store
 * @param {(import('../../lib/engine/engine.js').Reading & { text: string })|undefined} reading   undefined: the model has not read them, so there is nothing to say yet
 * @returns {'other'|'english'|'unclear'} for a moment still what was true of the words before
 */
export function useLanguage({ browser }, reading) {
  const [language, setLanguage] = useState(/** @type {'other'|'english'|'unclear'} */ ('unclear'));
  const text = reading?.text ?? '';
  useEffect(() => {
    let isWanted = true;
    // Without an answer there is no hint.
    languageOf(reading ?? { text }, browser.i18n.detectLanguage).catch(() => /** @type {const} */ ('unclear')).then((answer) => isWanted && setLanguage(answer));
    return () => {
      isWanted = false;
    };
  }, [text]);
  if (!reading) return 'unclear';
  return reading.familiar ? language : 'other';
}
