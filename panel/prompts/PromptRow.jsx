/** One prompt of the list: what it is called, what it finds, and everything that can be done with it. */
import { fingerprint } from '../../lib/matching/matching.js';
import { MESSAGE } from '../../lib/messages.js';
import { promptColour } from '../format.js';
import { IconButton, Switch } from '../ui.jsx';
import { NO_CHOICES } from '../view.js';
import { NEW } from './drafts.js';
import { editButtonId, fieldId } from './focus.js';
import { useIsForeign } from './language.js';
import { removePrompt, switchPrompt } from './undoable.js';
import { calledPrompt, foundText } from './words.js';

/**
 * @param {object} props
 * @param {import('../store.js').Store} props.store
 * @param {import('../../lib/settings/settings.js').Prompt} props.prompt
 * @param {number} props.at   its place in the list
 * @param {import('../view.js').View|undefined} props.finds   undefined: switched off, or not read by the model
 * @param {import('../App.jsx').PageProps['show']} props.show
 * @param {(...elementIds: string[]) => void} props.focusLater
 * @param {() => void} props.onEdit
 * @param {() => void} props.onMove
 */
export function PromptRow({ store, prompt, at, finds, show, focusLater, onEdit, onMove }) {
  const { id, name, text, enabled, collects, colour } = prompt;
  const { prompts } = store.settings;
  const called = calledPrompt(prompt);
  const reading = store.readings[fingerprint(text)];
  const isForeign = useIsForeign(store, reading && { text, familiar: reading.familiar });
  const focusRow = () => focusLater(editButtonId(id));

  /** @param {number} to @param {string} button */
  const move = (to, button) => {
    if (!prompts[to]) return;
    focusLater(button); // before Chrome 133 an element that moves loses the focus
    onMove();
    store.change({ type: 'move-prompt', id, to });
  };
  const remove = () => {
    const neighbour = prompts[at + 1] ?? prompts[at - 1];
    if (neighbour) focusLater(editButtonId(neighbour.id), fieldId(neighbour.id));
    else focusLater(fieldId(NEW));
    removePrompt(store, prompt, focusRow);
  };
  const open = () => {
    store.choose({ ...NO_CHOICES, prompt: id });
    show('posts');
  };
  const readNow = async () => {
    const { ok } = await store.ask(MESSAGE.READ_PROMPT, { text });
    if (!ok) return store.notify('The model on your computer still does not start. Restart the browser and try again.');
    focusRow();
    store.change({ type: 'edit-prompt', id }); // with any change the worker reads the prompts it has not read yet
  };

  return (
    <div class="prompt">
      <h3 class="prompt-title" title={name ? undefined : text}><span class="prompt-dot" style={{ '--colour': promptColour(colour) }} />{name || text}</h3>
      {name && <p class="prompt-text quiet" title={text}>{text}</p>}
      <Finds store={store} called={called} isOn={enabled} finds={finds} open={open} readNow={readNow} />
      {finds && isForeign && <p class="quiet">The model reads English best. In other languages it finds few matches.</p>}
      <div class="prompt-controls">
        <label class="prompt-switch">On <Switch label={`On: ${called}`} checked={enabled} onChange={(checked) => switchPrompt(store, prompt, { enabled: checked })} /></label>
        <label class="prompt-switch">Collects <Switch label={`Collects: ${called}`} checked={collects} disabled={!enabled} onChange={(checked) => switchPrompt(store, prompt, { collects: checked })} /></label>
        <span class="prompt-buttons">
          <IconButton id={`prompt-up-${id}`} icon="up" label={`Move ${called} up`} aria-disabled={at === 0} onClick={(event) => move(at - 1, event.currentTarget.id)} />
          <IconButton id={`prompt-down-${id}`} icon="down" label={`Move ${called} down`} aria-disabled={at === prompts.length - 1} onClick={(event) => move(at + 1, event.currentTarget.id)} />
          <IconButton id={editButtonId(id)} icon="pencil" label={`Edit ${called}`} onClick={onEdit} />
          <IconButton icon="trash" label={`Remove ${called}`} onClick={remove} />
        </span>
      </div>
    </div>
  );
}

/**
 * How many posts a prompt finds, as a button that opens them, or why it finds none.
 * @param {{ store: import('../store.js').Store, called: string, isOn: boolean, finds: import('../view.js').View|undefined, open: () => void, readNow: () => void }} props
 */
function Finds({ store, called, isOn, finds, open, readNow }) {
  if (!isOn) return <p class="quiet">Switched off, so it finds nothing.</p>;
  if (!finds) {
    return (
      <p class="prompt-unread">
        Finds nothing yet: the model on your computer {store.status?.model.state === 'failed' ? 'could not be started, so it never read this prompt.' : 'has not read this prompt.'}{' '}
        <button type="button" class="prompt-link" aria-label={`Read it now: ${called}`} onClick={readNow}>Read it now</button>
      </p>
    );
  }
  if (!store.posts.length) return null; // a number would sound as if the words were wrong
  const found = foundText(finds.list.length, finds.possible.length);
  if (!finds.list.length && !finds.possible.length) return <p class="quiet">{found}</p>;
  return <button type="button" class="prompt-link" aria-label={`${found}. Open the posts of ${called}`} onClick={open}>{found}</button>;
}
