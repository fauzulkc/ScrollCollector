/** The keys of the Posts page, and what this extension is. */
import { Fold, Section } from './parts.jsx';

/** @type {[keys: string[], does: string][]} */
const SHORTCUTS = [
  [['/'], 'Go to the search box'],
  [['↑', '↓'], 'Move between posts'],
  [['Home', 'End'], 'Go to the first or the last post'],
  [['Enter'], 'Show the whole post'],
  [['Ctrl', 'Enter'], 'Open the post on its site'],
  [['Space'], 'Mark or unmark a favourite'],
  [['Delete'], 'Remove the post'],
  [['Ctrl', 'Z'], 'Undo, while a message offers it'],
  [['Esc'], 'Go back to the list']
];

export const Keyboard = () => (
  <section class="settings-section">
    <Fold level="h2" title="Keyboard" summary="on the Posts page">
      <dl class="shortcuts">
        {SHORTCUTS.map(([keys, does]) => (
          <div key={does}><dt>{keys.map((key) => <kbd key={key}>{key}</kbd>)}</dt><dd>{does}</dd></div>
        ))}
      </dl>
    </Fold>
  </section>
);

/** @param {{ store: import('../store.js').Store }} props */
export const About = ({ store }) => (
  <Section title="About">
    <p>ScrollCollector {store.browser.runtime.getManifest().version}, made by Fauzul Chowdhury.</p>
    <ul class="never">
      <li>It never likes, writes or clicks anything on a page.</li>
      <li>It never reads what you type.</li>
      <li>It never sends a post anywhere, unless you choose a cloud service here.</li>
      <li>It has no account, no advertising and no usage statistics.</li>
    </ul>
    <p>
      <a href="https://github.com/fauzulkc/ScrollCollector" target="_blank" rel="noreferrer">Source code</a>, under the <a href="https://polyformproject.org/licenses/noncommercial/1.0.0" target="_blank" rel="noreferrer">PolyForm Noncommercial 1.0.0</a> licence.
      {' '}Questions: <a href="mailto:hi@fauzul.com">hi@fauzul.com</a>
    </p>
  </Section>
);
