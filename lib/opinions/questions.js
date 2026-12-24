/** Which questions are open, and what is asked. Pure. */
import { BAND, judge } from '../matching/matching.js';
import { withoutContacts } from './contacts.js';

/** @typedef {import('../collection/database.js').Post} Post */
/** @typedef {import('../matching/matching.js').ReadPrompt} ReadPrompt */
/** @typedef {import('../settings/settings.js').Settings} Settings */
/** @typedef {'browser'|import('../settings/secrets.js').Provider} Provider   who can be asked */
/** @typedef {{ row: number, fingerprint: string }} OpenQuestion   a post, and the words of a prompt */

/** Each question keeps the computer busy for a second or more, so only the newest ones are taken up. */
export const MOST_OPEN = 200;

/**
 * Whether a post is a possible match that nobody has given an opinion about, for exactly these words of the prompt.
 * @param {Post} post @param {ReadPrompt} prompt @param {Settings['strictness']} strictness
 */
export const isOpen = (post, prompt, strictness) => !post.answers[prompt.fingerprint] && judge(post, prompt, strictness).band === BAND.POSSIBLE;

/**
 * @param {Post[]} posts   newest first
 * @param {ReadPrompt[]} prompts
 * @param {Settings['strictness']} strictness
 * @returns {Map<string, OpenQuestion>} the newest first; the same question always has the same name
 */
export function openQuestions(posts, prompts, strictness) {
  const open = new Map();
  for (const post of posts) {
    for (const prompt of prompts) {
      if (open.size === MOST_OPEN) return open;
      if (isOpen(post, prompt, strictness)) open.set(`${post.row} ${prompt.fingerprint}`, { row: post.row, fingerprint: prompt.fingerprint });
    }
  }
  return open;
}

/** The first questions of several lists, each once. @param {...Map<string, OpenQuestion>} lists */
export const joined = (...lists) => new Map([...new Map(lists.flatMap((list) => [...list]))].slice(0, MOST_OPEN));

/**
 * What is asked about a post. The browser's model gets the text as it is. A cloud service learns no more than it needs.
 * @param {Provider} provider @param {Post} post @param {ReadPrompt} prompt @param {boolean} sendAuthor
 * @returns {import('./opinion.js').Question}
 */
export function questionFor(provider, post, prompt, sendAuthor) {
  if (provider === 'browser') return { prompt: prompt.text, text: post.text, author: '' };
  const text = withoutContacts(sendAuthor ? post.text : withoutNames(post));
  return { prompt: prompt.text, text, author: sendAuthor ? withoutContacts(post.author) : '' };
}

/**
 * A text without the names that ScrollCollector has put into it: the owner before the name of a repository, and whoever
 * wrote the words a post quotes (content/sites). Names in the words themselves stay: nobody can tell which they are.
 * @param {Post} post
 */
function withoutNames({ text, author }) {
  const words = author && text.startsWith(`${author}/`) ? text.slice(author.length + 1) : text;
  return words.replace(/((?:^|\n\n)“[^]*”) \([^\n”]*\)$/, '$1');
}
