/**
 * The first start: what is read, what never is, and where it stays. No page is read before the person has pressed one
 * of the two buttons. The Chrome Web Store asks for the same (user data policy, "prominent disclosure"): said here and
 * not only in a privacy policy, before anything is collected, and agreed to with an action of its own. So Enter in the
 * box does not start, and nothing is chosen beforehand.
 */
import { useId, useLayoutEffect, useState } from 'preact/hooks';
import { applyChange } from '../../lib/settings/changes.js';
import { siteName } from '../format.js';
import { EMPTY, NEW, useDrafts } from '../prompts/drafts.js';
import { fieldId, useFocusLater } from '../prompts/focus.js';
import { PromptField } from '../prompts/PromptEditor.jsx';
import { Button, Icon } from '../ui.jsx';

const EXAMPLES = ['Remote jobs', 'Easy recipes', 'Travel tips'];

/** @param {{ store: import('../store.js').Store }} props */
export function Welcome({ store }) {
  const [drafts, keep] = useDrafts();
  const [refusal, setRefusal] = useState('');
  const [isStarting, setIsStarting] = useState(false);
  const focusLater = useFocusLater();
  const agreement = useId();
  const { text } = drafts[NEW] ?? EMPTY;
  const sites = store.settings.sites.filter(({ enabled }) => enabled).map(({ host }) => siteName(host));

  // When this page has made way for the others, the focus is on the first of them.
  useLayoutEffect(() => () => { setTimeout(() => document.getElementById('tab-posts')?.focus()); }, []);

  /** @param {string} words */
  const write = (words) => {
    setRefusal('');
    keep(NEW, { ...EMPTY, text: words });
  };
  const start = async () => {
    setIsStarting(true);
    const { ok } = await store.change({ type: 'set', name: 'hasStarted', value: true });
    if (!ok) setIsStarting(false);
    return ok;
  };
  const startWithPrompt = async () => {
    const change = /** @type {const} */ ({ type: 'add-prompt', prompt: { id: crypto.randomUUID(), text } });
    try {
      applyChange(store.settings, change);
    } catch (error) {
      setRefusal(/** @type {Error} */ (error).message);
      return focusLater(fieldId(NEW));
    }
    // Both are on their way at once: a person who closes the panel now has started all the same.
    const [{ ok: isSaved }, hasStarted] = await Promise.all([store.change(change), start()]);
    if (isSaved && hasStarted) keep(NEW);
  };

  return (
    <main class="page">
      <div class="welcome">
        <h2>Keep the posts that match your words</h2>
        <ul class="welcome-facts">
          <li><Icon name="search" /><p><strong>Read:</strong> posts that appear on your screen on {new Intl.ListFormat('en-GB').format(sites)}, with author, link and a small picture fetched from the site.</p></li>
          <li><Icon name="hidden" /><p><strong>Never read:</strong> anything you type, private messages, other websites.</p></li>
          <li><Icon name="check" /><p><strong>Compared</strong> with your words, by a small model inside the extension.</p></li>
          <li><Icon name="download" /><p><strong>Kept on this computer.</strong> No account. Nothing is sent anywhere unless you switch on a cloud service yourself.</p></li>
        </ul>
        <div class="welcome-start">
          <PromptField id={fieldId(NEW)} rows={2} text={text} placeholder="In your own words" refusal={refusal} onText={write} />
          <div class={`welcome-examples${text && !EXAMPLES.includes(text) ? ' is-away' : ''}`}>
            {EXAMPLES.map((example) => <button key={example} type="button" onClick={() => { write(example); focusLater(fieldId(NEW)); }}>{example}</button>)}
          </div>
          <p id={agreement} class="quiet">Nothing is read until you press a button below. By pressing it you agree to the above.</p>
          <div class="welcome-actions">
            <Button kind="primary" aria-describedby={agreement} disabled={isStarting} onClick={startWithPrompt}>{isStarting ? 'Starting…' : 'Start collecting'}</Button>
            <Button aria-describedby={agreement} disabled={isStarting} onClick={start}>Collect everything for now</Button>
          </div>
        </div>
      </div>
    </main>
  );
}
