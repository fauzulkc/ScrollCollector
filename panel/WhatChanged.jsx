/**
 * Shown after an update from 0.11.0 or earlier: what this version reads and keeps differently. It stays until the
 * person has closed it, and until then no pictures are fetched (worker/previews.js).
 */
import { UNCOLLECTED_DAYS } from '../lib/collection/limits.js';
import { Button } from './ui.jsx';

/** @param {{ store: import('./store.js').Store }} props */
export const WhatChanged = ({ store }) => (
  <section class="news" aria-labelledby="news-title">
    <h2 id="news-title">ScrollCollector was updated and works differently now</h2>
    <ul>
      <li><strong>Nothing you type is read.</strong> Earlier versions could save a comment you had not sent yet as if it were a post, above all on Facebook and LinkedIn. It stayed in this browser unless you exported it or had a cloud service switched on. Please look through your older posts and remove what should not be there.</li>
      <li><strong>Only posts you scroll past are compared and kept.</strong> Before, it was everything a page had loaded. One that only may match is kept for {UNCOLLECTED_DAYS} days. One that a site marks as promoted is left out, unless you switch that on in the settings.</li>
      <li><strong>Only the sites in the settings are read.</strong> Chrome still allows it every website, because earlier versions wanted that. You can give it back in the settings, below the sites.</li>
      <li><strong>New posts get a small picture.</strong> It is fetched from the site that shows the post when the post is stored, also for one that only may match, and kept in this browser.</li>
      <li><strong>Matches can change.</strong> A new model reads your posts again. None is removed: those that match none of your prompts any more are at the end of the list. The list of the last version stays on this computer for 30 days, in case you go back to it, and is then deleted. What you remove here is removed there too.</li>
    </ul>
    <Button kind="primary" onClick={() => store.change({ type: 'set', name: 'hasNews', value: false })}>Got it</Button>
  </section>
);
