/** The invented posts every version is measured with. */
import { manyPosts } from '../../test/browser/helpers/seed.js';

/** Two prompts with nothing in common. The newest stored post of each has words no other post has, to see when it is drawn. */
export const SUBJECTS = Object.freeze([
  Object.freeze({ prompt: 'restaurants and good food', newest: 'The chef of this small restaurant cooks the best fish soup in town.', others: 'We had dinner at a new place near the station.' }),
  Object.freeze({ prompt: 'software engineering jobs', newest: 'We are hiring a backend software engineer for our payments team.', others: 'Our company is looking for a developer.' })
]);

const KINDS = ['news about', 'questions about', 'photographs of', 'books about', 'the history of', 'clubs for people who like', 'museums with'];
const THINGS = ['harbours and ferries', 'birds', 'night trains', 'chess', 'volcanoes', 'old pianos', 'space flight'];
/** Prompts about neither of the subjects: with one of them, as many as a person can have. */
export const OTHER_PROMPTS = Object.freeze(KINDS.flatMap((kind) => THINGS.map((thing) => `${kind} ${thing}`)));

/** Stored posts, oldest first: the subjects take turns, and no two posts have the same words. @param {number} count */
export function storedPosts(count) {
  return manyPosts(count).map((post, i) => {
    const subject = SUBJECTS[i % 2];
    return { ...post, subject, text: i < count - 2 ? `Number ${i}. ${subject.others} ${post.text}` : subject.newest };
  });
}

let written = 0;

/** A text nobody has seen that matches the prompt of the first subject. */
export const newMatch = () => `${SUBJECTS[0].newest} Note ${++written}.`;

const WORDS = 'the small house by our river has good bread and warm soup for every guest who comes in from cold rain this winter while music plays near open doors'.split(' ');

/** A text nobody has seen, of about so many tokens: common words are one token each. @param {number} tokens */
export function newText(tokens) {
  written++;
  return `Note ${written}: ${Array.from({ length: tokens - 5 }, (_, i) => WORDS[(written + i * (1 + (written % 4))) % WORDS.length]).join(' ')}`;
}
