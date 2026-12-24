/**
 * Words that are meant to keep something out, as in "remote jobs but not in sales". The model that reads every post
 * compares what texts are about, so with these words it finds even more about sales. The editor says so.
 */

/** What stands here belongs to the thing that is looked for, or it is a figure of speech: "jobs with no experience". */
const UNLESS = '(?! (?:an? )?(?:only|just|least|yet|to|one|longer|more|matter|doubt|code|coding|experience|degree|bake|knead) )';

const EXCLUSION = new RegExp(`(?<![\\p{L}\\p{N}'’-])(?:${[
  'not (?:about|from|in)|except|exclude|excluding|other than',
  `(?:(?:but|and) not|(?:but|and|with) no|(?<=[,(] ?)(?:not|no)|without)${UNLESS}`,
  // The whole prompt, as in "no politics or sports". A longer one names a kind of thing: "no equipment workouts".
  '(?<=^ )no(?= [^ ,]+(?:,| (?:or|and|please) | $))'
].join('|')})(?= [^\\d ])`, 'giu');

/** With no comma before it. "no" is Portuguese too, and mostly before a name then: "restaurantes no Porto". */
const PLAIN_NO = new RegExp(`(?<=[\\p{L}\\p{N}] )(?<! or )no(?= \\p{Ll})${UNLESS}`, 'u');

/**
 * @param {string} text
 * @returns {string} the words that are meant to keep something out, '' when there are none
 */
export function exclusionIn(text) {
  const line = ` ${text.trim().replace(/\s+/g, ' ')} `;
  for (const { 0: words, index } of line.matchAll(EXCLUSION)) {
    // With a capital letter on both sides it is a name: "Doctors Without Borders", "No Doubt".
    const isName = /\b\p{Lu}\p{Ll}+$/u.test(words) && /^ \p{Lu}/u.test(line.slice(index + words.length));
    if (!isName) return words.toLowerCase();
  }
  return PLAIN_NO.test(line) ? 'no' : '';
}
