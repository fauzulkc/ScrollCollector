/** Writing a prompt: its words, what they would find among the posts that are there, and a name if it needs one. */
import { useEffect, useId, useMemo, useState } from 'preact/hooks';
import { collectingPrompts } from '../../lib/matching/matching.js';
import { MESSAGE, UNDO_SECONDS } from '../../lib/messages.js';
import { RefusedChange } from '../../lib/settings/changes.js';
import { MAXIMUM_NAME_LENGTH } from '../../lib/settings/settings.js';
import { Button } from '../ui.jsx';
import { EMPTY } from './drafts.js';
import { exclusionIn } from './exclusions.js';
import { findsOf } from './finds.js';
import { fieldId } from './focus.js';
import { useLanguage } from './language.js';
import { useReading } from './reading.js';
import { calledPrompt, foundText } from './words.js';

/** @typedef {import('../store.js').Store} Store */
/** @typedef {import('./drafts.js').Draft} Draft */

/** How many posts are shown as examples of what the words find. */
const EXAMPLES = 3;

/**
 * The box for the words of a prompt. Why they cannot be saved is said right below it.
 * @param {{ text: string, onText: (text: string) => void, refusal: string } & import('preact').TextareaHTMLAttributes<HTMLTextAreaElement>} props
 */
export function PromptField({ text, onText, refusal, ...rest }) {
  const id = useId();
  return (
    <div class="prompt-field">
      <label>
        <span class="prompt-question">What are you looking for?</span>
        <textarea class="field" value={text} aria-invalid={refusal !== ''} aria-describedby={id} onInput={(event) => onText(event.currentTarget.value)} {...rest} />
      </label>
      <p id={id} class="prompt-refusal" role="alert">{refusal}</p>
    </div>
  );
}

/**
 * @param {object} props
 * @param {Store} props.store
 * @param {string} props.id   of the prompt, or NEW
 * @param {import('../../lib/settings/settings.js').Prompt} [props.prompt]   undefined: the words become a new one
 * @param {Draft} props.draft
 * @param {(draft: Draft) => void} props.keep
 * @param {() => void} props.close
 * @param {() => void} props.reopen   with this draft
 * @param {import('../App.jsx').PageProps['show']} props.show
 */
export function PromptEditor({ store, id, prompt, draft, keep, close, reopen, show }) {
  const [refusal, setRefusal] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const { name, text } = draft;
  const saved = prompt ?? EMPTY;
  const isChanged = text !== saved.text || name !== saved.name;
  const called = prompt ? calledPrompt(prompt) : 'your new prompt';
  // Another change can make the reason untrue. If it is still true, the preview says it.
  useEffect(() => setRefusal(''), [store.settings]);

  /** @param {Partial<Draft>} part */
  const write = (part) => {
    setRefusal('');
    keep({ name, text, ...part });
  };
  /** @param {Event} event */
  const save = async (event) => {
    event.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    const change = prompt ? { type: 'edit-prompt', id, name, text } : { type: 'add-prompt', prompt: { id: crypto.randomUUID(), name, text }, at: 0 };
    const { ok, error } = await store.ask(MESSAGE.CHANGE_SETTINGS, { change });
    setIsSaving(false);
    if (ok) return close();
    setRefusal(error);
    document.getElementById(fieldId(id))?.focus();
  };
  const cancel = () => {
    setRefusal('');
    close();
    if (isChanged) store.notify(prompt ? `Your changes to ${called} were not saved.` : 'Your new prompt was not saved.', { label: 'Undo', run: reopen }, UNDO_SECONDS);
  };
  /** @param {KeyboardEvent} event */
  const onKeyDown = (event) => {
    // While a letter is still being put together, the key belongs to it.
    if (event.isComposing || isSaving) return;
    if (event.key === 'Escape' && prompt) cancel(); // the box for a new prompt is always open
    else if (event.key === 'Enter' && !event.shiftKey && event.target instanceof HTMLTextAreaElement) save(event);
  };

  return (
    <form class="prompt-editor" aria-label={prompt ? `Edit ${called}` : 'New prompt'} onSubmit={save} onKeyDown={onKeyDown}>
      <PromptField id={fieldId(id)} rows={prompt ? 3 : 1} text={text} placeholder="For example: remote jobs for designers" readOnly={isSaving} refusal={refusal} onText={(words) => write({ text: words })} />
      {(prompt || isChanged) && (
        <>
          <Preview store={store} id={prompt?.id} text={refusal ? '' : text} show={show} />
          <label>
            Name (optional)
            <input class="field" value={name} maxLength={MAXIMUM_NAME_LENGTH} readOnly={isSaving} placeholder="Shown instead of the words" autocomplete="off" onInput={(event) => write({ name: event.currentTarget.value })} />
          </label>
          {!prompt && !collectingPrompts(store.settings).length && <p class="quiet">Once you add it, posts that do not match are no longer collected or listed.</p>}
          <div class="prompt-editor-actions">
            <Button type="submit" kind="primary" aria-label={prompt && `Save ${called}`}>{isSaving ? 'Saving…' : prompt ? 'Save' : 'Add prompt'}</Button>
            <Button aria-label={`Cancel ${called}`} disabled={isSaving} onClick={cancel}>Cancel</Button>
          </div>
        </>
      )}
    </form>
  );
}

/** What the words would find, said while they are written. @param {{ store: Store, id: string|undefined, text: string, show: import('../App.jsx').PageProps['show'] }} props */
function Preview({ store, id, text, show }) {
  const { posts, study } = store;
  const answer = useReading(store, text);
  const reading = answer === 'failed' ? undefined : answer;
  const language = useLanguage(store, reading);
  const exclusion = reading && language !== 'other' ? exclusionIn(reading.text, language === 'english') : '';
  const finds = useMemo(() => {
    if (!reading) return;
    try {
      return findsOf(store, id, reading);
    } catch (error) {
      if (error instanceof RefusedChange) return error.message;
      throw error;
    }
  }, [reading, study]);

  let found = '';
  /** @type {number[]} */
  let strongest = [];
  if (answer === 'failed') found = 'The model on your computer does not answer, so nothing can be counted now. You can save the prompt all the same.';
  else if (typeof finds === 'string') found = finds;
  else if (posts.length && finds) {
    found = foundText(finds.list.length, finds.possible.length, posts.length);
    strongest = [...finds.list, ...finds.possible].slice(0, EXAMPLES);
  } else if (posts.length && text.trim()) found = 'Looking through your posts…';

  // Only what changes is read aloud, so that a new number does not repeat the hints.
  return (
    <div class="prompt-preview">
      <div role="status" aria-atomic="false">
        <p class="prompt-found">{found}</p>
        {language === 'other' && <p>The model on your computer reads English best. In other languages it finds few matches, often only possible ones. For English posts, write the prompt in English.</p>}
        {exclusion && <p class="quiet">The model also looks for what comes after “{exclusion}”. To keep something out, use the <button type="button" class="prompt-link" onClick={() => show('settings')}>ignore lists in Settings</button>.</p>}
      </div>
      <ol class="prompt-examples" aria-label="The strongest of them">
        {strongest.map((position) => <li key={posts[position].row}>{posts[position].text}</li>)}
      </ol>
      <p class="quiet">{posts.length ? 'Short is fine. Reword it and watch the number; longer is not always better.' : 'Short is fine; longer is not always better.'}</p>
    </div>
  );
}
