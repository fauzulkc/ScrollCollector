/** What a card shows besides the post itself: why it is in the list, its topic, and what of it can be ignored. Pure. */
import { BAND, collectingPrompts, strengthLabel } from '../../lib/matching/matching.js';
import { topicName } from '../../lib/matching/topics.js';
import { foldText } from '../../lib/text.js';
import { promptColour, promptName, siteName } from '../format.js';
import { matchesOf } from '../view.js';
import { insideSentence } from './people.js';

/** @typedef {import('../../lib/settings/settings.js').Settings} Settings */
/** A prompt on a card (docs/DESIGN.md D-3). @typedef {{ id: string, name: string, colour: string, strength: string, isChosen: boolean, onlySorts: boolean }} Chip */
/** An entry for an ignore list, and what it hides. @typedef {{ list: keyof import('../../lib/settings/settings.js').Ignored, value: string, name: string, isIgnored: boolean }} Ignorable */

/**
 * @typedef {object} CardFacts
 * @property {Chip[]} possible      prompts the post may match, where that is why it is shown
 * @property {Chip[]} matches       prompts it matches
 * @property {string} why           a few words when no prompt explains it, or who said that it matches; '' = nothing to add
 * @property {string} author        its key, for the author filter
 * @property {string|null} topic
 * @property {string[]} hiddenTopics   topics that are not offered
 * @property {Ignorable[]} ignorables
 */

/** Who can say that a post matches, besides the model that reads every post. */
const SAID_BY = { browser: 'Said by Chrome\'s model', openai: 'Said by OpenAI', jev: 'Said by Jev' };

/**
 * @param {{ study: import('../view.js').Study, settings: Settings, choices: import('../view.js').Choices }} panel
 * @param {import('./items.js').PostItem} item
 * @returns {CardFacts}
 */
export function factsOf({ study, settings, choices }, { post, position, group }) {
  const all = matchesOf(study, position);
  const isChosen = (/** @type {typeof all[number]} */ { prompt }) => prompt.id === choices.prompt;
  const chipOf = (/** @type {typeof all[number]} */ match) => ({
    id: match.prompt.id,
    name: promptName(match.prompt),
    colour: promptColour(settings.prompts.findIndex(({ id }) => id === match.prompt.id)),
    strength: strengthLabel(match.strength),
    isChosen: isChosen(match),
    onlySorts: !match.prompt.collects
  });
  // The chosen prompt comes first, the others stay in the person's order.
  const ordered = [...all.filter(isChosen), ...all.filter((match) => !isChosen(match))];
  const matches = ordered.filter(({ band }) => band === BAND.MATCH);
  const possible = group === 'possible' ? ordered.filter(({ band }) => band === BAND.POSSIBLE) : [];
  const explaining = matches.filter((match) => match.prompt.collects || isChosen(match));
  const topic = study.topics[position];
  return {
    possible: possible.map(chipOf),
    matches: matches.map(chipOf),
    why: possible.length ? '' : explaining.length ? saidBy(explaining) : withoutPrompt(post, group, settings),
    author: study.authors[position],
    topic,
    hiddenTopics: settings.hiddenTopics,
    ignorables: ignorablesOf(post, topic, settings)
  };
}

/** Whose words made it a match, when it was not the model that reads every post. @param {ReturnType<typeof matchesOf>} matches */
function saidBy(matches) {
  const [{ by }] = matches;
  return by !== 'model' && matches.every((match) => match.by === by) ? SAID_BY[by] : '';
}

/** @param {import('../view.js').PanelPost} post @param {import('./items.js').Group} group @param {Settings} settings */
function withoutPrompt(post, group, settings) {
  if (post.favourite) return 'Here as a favourite';
  if (post.kept) return 'Kept by you';
  if (!collectingPrompts(settings).length) return 'Every post is collected';
  if (group === 'earlier') return 'Collected earlier, no match now';
  return 'Not compared with your prompts yet';
}

/** @param {import('../view.js').PanelPost} post @param {string|null} topic @param {Settings} settings @returns {Ignorable[]} */
function ignorablesOf(post, topic, { ignored }) {
  const entries = /** @type {const} */ ([
    ['authors', post.author, `everything by ${insideSentence(post.author)}`],
    ['sites', post.site, `everything from ${siteName(post.site)}`],
    ['topics', topic ?? '', `everything with the topic ${topicName(topic)}`],
    ['links', post.url, 'this post, by its address']
  ]);
  return entries.filter(([, value]) => value).map(([list, value, name]) => ({ list, value, name, isIgnored: ignored[list].some((entry) => foldText(entry) === foldText(value)) }));
}
