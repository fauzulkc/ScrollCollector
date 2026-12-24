/**
 * Whether a prompt is in another language than English, for the note that says what this means. It decides nothing:
 * matching has a rule of its own (`familiar` in lib/engine/engine.js), which only looks at the letters of a prompt.
 *
 * Chrome's detector is made for whole pages: of short English prompts it takes two in three for another language. So
 * it is asked about the words behind some English ones. Of 1,004 English prompts 5 are still taken for another language
 * then, and 317 of 494 in ten other languages with Latin letters are.
 */
import { useEffect, useState } from 'preact/hooks';

const BEGINNINGS = ['when there is', 'then there was', 'should there be', 'more about the', 'we wrote about the'];
/** Behind so many of them the words have to be taken for another language. */
const MOST = 4;
/** Fewer letters say too little, except in other scripts. */
const LEAST_LETTERS = 13;

/** Letters that English is never written in. One Greek letter is a sign ("λ calculus"), three are a word. */
const OTHER_SCRIPT = /[\p{L}--[\p{Script=Latin}\p{Script=Greek}\p{Script=Common}\p{Script=Inherited}]]|\p{Script=Greek}{3}/v;

/** Words with a capital letter are a name, with the small ones between them: "news about Ursula von der Leyen". */
const NAME = "\\p{Lu}[\\p{L}\\p{M}\\p{N}'’-]*";
const NAMES = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${NAME}(?:(?: \\p{Ll}{1,3}){1,2} ${NAME})*`, 'gu');
/** In German every noun has a capital letter. Then one of these stands between them. */
const GERMAN = /(?<!\p{L})(?:für|über|und|mit|zum|zur|im|nach|aus|bei|gegen|ohne|auf|als|eine?|einen)(?!\p{L})/u;

/** @param {string} text @param {typeof chrome.i18n.detectLanguage} detect @returns {Promise<boolean>} */
export async function isOtherThanEnglish(text, detect) {
  /** @param {string} words */
  const isTakenForAnother = async (words) => {
    const answers = await Promise.all(BEGINNINGS.map((beginning) => detect(`${beginning} ${words}`)));
    return answers.filter(({ languages: [first] }) => first && first.language !== 'en').length >= MOST;
  };
  if (OTHER_SCRIPT.test(text)) return true;
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length < LEAST_LETTERS || !(await isTakenForAnother(text))) return false;
  const beside = text.replace(NAMES, '');
  return beside === text || GERMAN.test(text) || isTakenForAnother(beside);
}

/**
 * Whether the note is due: the model hardly knows the words, or they are in another language.
 * @param {import('../store.js').Store} store
 * @param {{ text: string, familiar: boolean }|undefined} reading   undefined: the model has not read them, so there is nothing to say yet
 * @returns {boolean} for a moment still what was true of the words before
 */
export function useIsForeign({ browser }, reading) {
  const [isOther, setIsOther] = useState(false);
  const text = reading?.text ?? '';
  useEffect(() => {
    let isWanted = true;
    // Without an answer there is no note.
    isOtherThanEnglish(text, browser.i18n.detectLanguage).catch(() => false).then((answer) => isWanted && setIsOther(answer));
    return () => {
      isWanted = false;
    };
  }, [text]);
  return reading !== undefined && (isOther || !reading.familiar);
}
