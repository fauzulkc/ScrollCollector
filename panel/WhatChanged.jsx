/**
 * Shown after an update from 0.11.0 or earlier: what this version reads and keeps differently. It stays until the
 * person has closed it, and until then nothing that is new for them starts (worker/previews.js).
 */
import { DEFAULT_SITES } from '../lib/sites.js';
import { Button } from './ui.jsx';

/** @param {{ store: import('./store.js').Store, show: import('./App.jsx').PageProps['show'] }} props */
export function WhatChanged({ store, show }) {
  const hasOwnSites = store.settings.sites.some(({ host }) => !DEFAULT_SITES.some((site) => site.host === host));
  return (
    <section class="news" aria-labelledby="news-title">
      <h2 id="news-title">ScrollCollector was updated and works differently now</h2>
      <ul>
        <li><strong>Nothing you type is read.</strong> Earlier versions could save a comment you had not sent yet as if it were a post, above all on Facebook and LinkedIn. It stayed in this browser unless you exported it or had a cloud service switched on. Please look through your older posts and remove what should not be there.</li>
        <li><strong>Only posts you scroll past are read.</strong> Before, it was everything a page had loaded.</li>
        <li><strong>Collected posts get a small picture.</strong> It is loaded from the site that shows the post, and kept in this browser.</li>
        <li><strong>Matches can change.</strong> A new model reads your posts again. None is removed: those that match none of your prompts any more are at the end of the list.</li>
        {hasOwnSites && <li><strong>Websites you added need your permission again.</strong> Chrome asks for each of them. <Button onClick={() => show('settings')}>Show sites</Button></li>}
      </ul>
      <Button kind="primary" onClick={() => store.change({ type: 'set', name: 'hasNews', value: false })}>Got it</Button>
    </section>
  );
}
