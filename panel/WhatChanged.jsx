/**
 * Shown after an update from 0.11.0 or earlier: what this version reads and keeps differently. It stays until the
 * person has closed it, and until then no pictures are fetched (worker/previews.js).
 */
import { useEffect, useState } from 'preact/hooks';
import { OLDER_LIST_DAYS, UNCOLLECTED_DAYS } from '../lib/collection/limits.js';
import { readLeftOut } from '../lib/collection/older-data.js';
import { MAXIMUM_IGNORED, MAXIMUM_PROMPT_LENGTH, MAXIMUM_PROMPTS } from '../lib/settings/settings.js';
import { shorten } from '../lib/text.js';
import { count, listed, promptName } from './format.js';
import { Button } from './ui.jsx';

/** @typedef {import('../lib/collection/import-v3.js').LeftOut} LeftOut */

/** Letters of a prompt without a name. */
const LONGEST_NAME = 60;

/** @param {{ store: import('./store.js').Store }} props */
export const WhatChanged = ({ store }) => (
  <section class="news" aria-labelledby="news-title">
    <h2 id="news-title">What is different after the update</h2>
    <ul>
      <LeftOutOf storage={store.browser.storage.local} />
      <li><strong>Nothing you type is read.</strong> Earlier versions could save a comment you had not sent yet as if it were a post, above all on Facebook and LinkedIn. It stayed in this browser unless you exported it or had a cloud service switched on. Please look through your older posts and remove what should not be there.</li>
      <li><strong>Only posts you scroll past are compared and kept.</strong> Before, it was everything a page had loaded. Possible matches stay {UNCOLLECTED_DAYS} days. Promoted posts are left out, unless you switch them on in the settings.</li>
      <li><strong>Only the sites in the settings are read.</strong> Chrome still allows it every website, because earlier versions wanted that. You can give it back in the settings, below the sites.</li>
      <li><strong>New posts get a small picture,</strong> once you press “Got it”. When a post is stored, also as a possible match, its picture is fetched from the site that shows it and kept in this browser.</li>
      <li><strong>Matches can change.</strong> A new model reads your posts again. None is removed: those that no prompt matches any more are at the end of the list. The list of the last version stays on this computer for {OLDER_LIST_DAYS} days, in case you go back to it, and is then deleted. What you remove here is removed there too.</li>
    </ul>
    <Button kind="primary" onClick={() => store.change({ type: 'set', name: 'hasNews', value: false })}>Got it</Button>
  </section>
);

/** Almost everybody had less than there is room for, and sees nothing here. @param {{ storage: chrome.storage.StorageArea }} props */
function LeftOutOf({ storage }) {
  const [sentences, setSentences] = useState(/** @type {string[]} */ ([]));
  useEffect(() => {
    readLeftOut(storage).then((leftOut) => setSentences(sentencesAbout(leftOut)), () => {});
  }, [storage]);
  return sentences.length > 0 && <li><strong>There was no room for everything.</strong> {sentences.join(' ')}</li>;
}

/** @param {LeftOut} leftOut */
function sentencesAbout({ prompts, cut, ignored }) {
  const were = (/** @type {number} */ number) => (number === 1 ? 'was' : 'were');
  const these = (/** @type {LeftOut['prompts']} */ some) => `${listed(some.map((prompt) => `“${shorten(promptName(prompt), LONGEST_NAME)}”`))} ${were(some.length)}`;
  return [
    prompts.length > 0 && `There can be ${MAXIMUM_PROMPTS} prompts: ${these(prompts)} left out.`,
    cut.length > 0 && `A prompt can have ${count(MAXIMUM_PROMPT_LENGTH)} characters: ${these(cut)} cut.`,
    ignored > 0 && `There can be ${MAXIMUM_IGNORED} ignored words and as many links: the oldest ${ignored === 1 ? 'one' : count(ignored)} ${were(ignored)} left out.`
  ].filter((sentence) => sentence !== false);
}
