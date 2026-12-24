/** The Prompts page: what is collected right now, a place for a new prompt, the person's prompts, and how strict they are. */
import { useMemo, useRef } from 'preact/hooks';
import { EMPTY, NEW, useDrafts } from '../prompts/drafts.js';
import { listOf } from '../prompts/finds.js';
import { editButtonId, fieldId, useFocusLater } from '../prompts/focus.js';
import { PromptEditor } from '../prompts/PromptEditor.jsx';
import { PromptRow } from '../prompts/PromptRow.jsx';
import { Strictness } from '../prompts/Strictness.jsx';
import { calledPrompt, collectedNow } from '../prompts/words.js';

/** @param {import('../App.jsx').PageProps} props */
export function PromptsPage({ store, isShown, show }) {
  // Counting takes time, so nothing is drawn again while nobody looks at this page.
  const drawn = useRef(/** @type {import('preact').VNode|null} */ (null));
  if (isShown) drawn.current = <Prompts store={store} show={show} />;
  return drawn.current;
}

/** @param {Pick<import('../App.jsx').PageProps, 'store'|'show'>} props */
function Prompts({ store, show }) {
  const { study } = store;
  const { prompts } = store.settings;
  const [drafts, keep] = useDrafts();
  const moved = useRef(''); // no state, because its new place can only be said when the list has changed
  const focusLater = useFocusLater();
  const finds = useMemo(() => new Map(study.prompts.map(({ id }) => [id, listOf(study, id)])), [study]);
  const movedTo = prompts.findIndex(({ id }) => id === moved.current);

  /** @param {string} id of the prompt, or NEW @param {import('../prompts/drafts.js').Draft} draft */
  const write = (id, draft) => {
    keep(id, draft);
    focusLater(fieldId(id));
  };
  /** @param {string} id @param {import('../prompts/drafts.js').Draft} draft @param {import('../../lib/settings/settings.js').Prompt} [prompt] */
  const editorOf = (id, draft, prompt) => (
    <PromptEditor store={store} id={id} prompt={prompt} draft={draft} keep={(next) => keep(id, next)} reopen={() => write(id, draft)} close={() => {
      keep(id);
      focusLater(editButtonId(id), fieldId(id));
    }} />
  );

  return (
    <div class="prompts">
      <p role="status">{collectedNow(store)}</p>
      {editorOf(NEW, drafts[NEW] ?? EMPTY)}
      {prompts.length > 0 && (
        <>
          <section>
            <h2>Your prompts</h2>
            <ul class="prompts-list">
              {prompts.map((prompt, at) => {
                const { id, name, text } = prompt;
                const draft = drafts[id];
                return (
                  <li key={id}>
                    {draft ? editorOf(id, draft, prompt) : <PromptRow store={store} prompt={prompt} at={at} finds={finds.get(id)} show={show} focusLater={focusLater} onEdit={() => write(id, { name, text })} onMove={() => { moved.current = id; }} />}
                  </li>
                );
              })}
            </ul>
            <p class="visually-hidden" role="status">{movedTo >= 0 && `${calledPrompt(prompts[movedTo])} is now ${movedTo + 1} of ${prompts.length}.`}</p>
            <p class="quiet">With “Collects” switched off, a prompt only sorts: you can open its matches, but it does not decide what is collected.</p>
          </section>
          <Strictness store={store} />
        </>
      )}
    </div>
  );
}
