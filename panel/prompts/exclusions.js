/**
 * Words that are meant to keep something out, as in "remote jobs but not in sales". The model that reads every post
 * compares what texts are about, so with these words it finds even more about sales. The editor says so.
 */

/** What stands here belongs to the thing that is looked for, or it is a figure of speech: "but not only for beginners". */
const UNLESS = '(?! (?:an? )?(?:only|just|least|yet|to|too|no|one|longer|more|matter|doubt|forgotten|code|coding|experience|degree|bake|knead)(?![\\p{L}\\p{N}]))';
/** "countries that have no army", "apps with no ads", "how to say no politely" */
const SAID = '(?<! (?:is|are|was|were|be|have|has|had|with|say|saying|or|yes|yes and) )';
/** Nothing more comes, as in "no politics or sports". A longer one names a kind of thing: "no equipment workouts". */
const ALONE = '(?= [^ \\d,.;!][^ ,.;!]*(?: (?:posts|stuff|content|please))*(?:[,.;!]| (?:or|and) | $))';

const EXCLUSION = new RegExp(`(?<![\\p{L}\\p{N}'’-])(?:${[
  '(?:except|exclude|excluding|other than|not (?:about|from|in))(?=:? [^ ])',
  `(?:(?:but|and) not|${SAID}(?:but|and) no|without(?! an? ))(?= [^\\d ])${UNLESS}`,
  // Something new begins: "Remote jobs. No agencies.", "remote jobs - not sales"
  `(?<=(?:[,;:.!?…(\\[]| [–—/|-]) ?)(?:not|no)(?= [^\\d ])${UNLESS}`,
  `(?<=^ )no${UNLESS}${ALONE}`
].join('|')})`, 'giu');

/** Between two words a capital letter says that it begins something new: "remote jobs NO agencies". */
const LOUD_NO = /(?<=[\p{Ll}\p{N}] )(?:NO(?= [^\d ])|No(?= \p{Ll}))/u;
/** A small one does so in English, but it is "in the" in Portuguese: "remote jobs no sales", "futebol no Brasil". */
const PLAIN_NO = new RegExp(`(?<=[\\p{L}\\p{N}] )${SAID}no${UNLESS}${ALONE}`, 'u');

/**
 * @param {string} text
 * @param {boolean} isEnglish   surely
 * @returns {string} the words that are meant to keep something out, '' when there are none
 */
export function exclusionIn(text, isEnglish) {
  const line = ` ${text.trim().replace(/\s*\n\s*/g, ' / ').replace(/\s+/g, ' ')} `;
  for (const { 0: words, index } of line.matchAll(EXCLUSION)) {
    // With a capital letter on both sides it is a name, unless a sentence begins there: "Doctors Without Borders", "No Doubt".
    const isName = /\b\p{Lu}\p{Ll}+$/u.test(words) && /^ \p{Lu}/u.test(line.slice(index + words.length)) && !/[.!?;:] $/.test(line.slice(0, index));
    if (!isName) return words.toLowerCase();
  }
  return LOUD_NO.test(line) || (isEnglish && PLAIN_NO.test(line)) ? 'no' : '';
}
