/** Saves posts as a file, and adds the posts of a file that was saved before. */
import { useRef, useState } from 'preact/hooks';
import { toCsv } from '../../lib/export/csv.js';
import { fileName } from '../../lib/export/entry.js';
import { toHtml } from '../../lib/export/html.js';
import { toJson } from '../../lib/export/json.js';
import { NotRestored, readBackup } from '../../lib/export/restore.js';
import { PLACE } from '../../lib/matching/matching.js';
import { topicName } from '../../lib/matching/topics.js';
import { MAXIMUM_RESTORED, MESSAGE } from '../../lib/messages.js';
import { foldText, MAXIMUM_TEXT } from '../../lib/text.js';
import { MAXIMUM_COLLECTED } from '../../lib/collection/limits.js';
import { count, counted, promptName, siteName } from '../format.js';
import { whatGoesFirst } from '../limits.js';
import { insideSentence } from '../posts/people.js';
import { Button, Guard } from '../ui.jsx';
import { IGNORED, matchesOf, NO_TOPIC } from '../view.js';

/** @typedef {import('../store.js').Store} Store */
/** @typedef {import('../view.js').Study} Study */
/** @typedef {import('../view.js').Choices} Choices */
/** @typedef {import('../../lib/settings/settings.js').Prompt} Prompt */

/** @typedef {{ prompts: Prompt[], about: string, byDay: boolean, at: number }} How   see lib/export/ */

/** @type {{ extension: string, type: string, name: string, use: string, write: (entries: import('../../lib/export/entry.js').Entry[], how: How) => Iterable<string> }[]} */
const FILES = [
  { extension: 'json', type: 'application/json', name: 'JSON', use: 'Backup with your marks and prompts. It can be restored below, also on another computer.', write: toJson },
  { extension: 'csv', type: 'text/csv', name: 'CSV', use: 'Table for Excel, LibreOffice and other spreadsheets.', write: toCsv },
  { extension: 'html', type: 'text/html', name: 'HTML', use: 'Page to read, search, print or send. It works without internet.', write: toHtml }
];

/** How long the page may be busy before the browser gets a turn, in milliseconds. */
const LONGEST_TURN = 16;

/** @param {import('../App.jsx').PageProps} props */
export const ExportPage = ({ store, isShown }) => (
  <div class="export">
    <Guard again={isShown} instead={<SaveEverything store={store} />}><SavePosts store={store} /></Guard>
    <RestorePosts store={store} />
  </div>
);

/** @param {{ store: Store }} props */
function SavePosts({ store }) {
  const { study, view, choices } = store;
  const [picked, setPicked] = useState(/** @type {'listed'|'whole'|undefined} */ (undefined));
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState('');
  const filters = filtersInWords(choices, study);
  const whole = wholeCollection(study);
  // Until the person picks: what they narrowed the list down to, else everything.
  const scope = picked ?? (filters ? 'listed' : 'whole');
  const positions = scope === 'listed' ? view.list : whole;

  /** @param {typeof FILES[number]} file */
  const save = async (file) => {
    if (isSaving) return;
    setIsSaving(true);
    setMessage(`Preparing ${counted(positions.length, 'post')}…`);
    // The posts as they are now: the list may change while the file is written.
    const entries = positions.map((i) => ({ post: study.posts[i], matches: matchesOf(study, i), topic: study.topics[i], place: study.places[i] }));
    const how = {
      prompts: store.settings.prompts,
      about: scope === 'whole' ? 'The whole collection.' : filters ? `Posts ${filters}.` : 'The posts that were listed.',
      byDay: scope === 'whole' || !isStrongestFirst(choices),
      at: Date.now()
    };
    const name = await saveFile(file, entries, how);
    const isPart = file.extension === 'json' && entries.length < whole.length;
    setMessage(`${handedOver(entries.length, name)}${isPart ? ` This is a part of your ${counted(whole.length, 'post')}: for a full backup choose the whole collection.` : ''}`);
    setIsSaving(false);
  };

  return (
    <section aria-labelledby="save-title">
      <h2 id="save-title">Save posts as a file</h2>
      <div role="radiogroup" aria-labelledby="save-title" class="export-choices">
        <Choice checked={scope === 'listed'} onPick={() => setPicked('listed')} title={`The ${counted(view.list.length, 'post')} listed now`} explanation={filters ? `${filters[0].toUpperCase()}${filters.slice(1)}.` : 'No filter is set on the Posts page.'} />
        <Choice checked={scope === 'whole'} onPick={() => setPicked('whole')} title={`The whole collection (${counted(whole.length, 'post')})`} explanation={hiddenInWords(whole, study)} />
      </div>
      <ul class="export-files">
        {FILES.map((file) => (
          <li key={file.extension}>
            <Button icon="download" disabled={!positions.length} aria-disabled={isSaving} aria-label={`Save ${counted(positions.length, 'post')} as ${file.name}`} onClick={() => save(file)}>{file.name}</Button>
            <span>{file.use}</span>
          </li>
        ))}
      </ul>
      <p class="export-message" role="status">{message}</p>
      <p class="quiet">Times say when a post was collected, not when it was published. A post longer than {count(MAXIMUM_TEXT)} characters is saved only up to there and ends with “…”. Pictures are not in the files.</p>
    </section>
  );
}

/** What is left when nothing can be worked out about the posts: all of them, as they are stored. @param {{ store: Store }} props */
function SaveEverything({ store: { posts, settings } }) {
  const [message, setMessage] = useState('');
  const save = async () => {
    const entries = posts.map((post) => ({ post, matches: [], topic: post.topic, place: PLACE.LIST }));
    setMessage(handedOver(entries.length, await saveFile(FILES[0], entries, { prompts: settings.prompts, about: '', byDay: true, at: Date.now() })));
  };
  return (
    <section aria-labelledby="save-title">
      <h2 id="save-title">Save posts as a file</h2>
      <p>Something is wrong: your posts cannot be compared with your prompts at the moment. You can still save all of them as a backup.</p>
      <Button icon="download" onClick={save}>Save all {counted(posts.length, 'post')}</Button>
      <p class="export-message" role="status">{message}</p>
    </section>
  );
}

/** @param {{ checked: boolean, onPick: () => void, title: string, explanation: string }} props */
const Choice = ({ checked, onPick, title, explanation }) => (
  <label class="export-choice">
    <input type="radio" name="export-choice" checked={checked} onChange={onPick} />
    <span>{title}<span class="quiet">{explanation}</span></span>
  </label>
);

/** @param {{ store: Store }} props */
function RestorePosts({ store }) {
  const input = useRef(/** @type {HTMLInputElement|null} */ (null));
  /** While it works; the total is 0 until the file has been read. */
  const [progress, setProgress] = useState(/** @type {{ done: number, total: number }|undefined} */ (undefined));
  const [message, setMessage] = useState('');
  const [isOldFile, setIsOldFile] = useState(false);
  const [offered, setOffered] = useState(/** @type {Prompt[]} */ ([]));
  const collected = store.posts.filter((post) => post.collected).length;
  const isKnown = (/** @type {Prompt} */ { text }) => store.settings.prompts.some((prompt) => foldText(prompt.text) === foldText(text));

  /** @param {File} file */
  const restore = async (file) => {
    setMessage('');
    setIsOldFile(false);
    setOffered([]);
    setProgress({ done: 0, total: 0 });
    try {
      const { posts, prompts, broken, isOld } = readBackup(await file.text());
      const added = await restorePosts(store, posts, setProgress);
      setIsOldFile(isOld);
      setMessage(`Added ${counted(added, 'post')}, ${count(posts.length - added)} ${posts.length - added === 1 ? 'was' : 'were'} already there.${broken ? ` ${counted(broken, 'entry', 'entries')} in the file could not be read.` : ''}`);
      setOffered(prompts.filter((prompt) => !isKnown(prompt)));
    } catch (error) {
      setMessage(error instanceof NotRestored ? error.message : 'The file could not be opened. Nothing was changed. Choose it again.');
    }
    setProgress(undefined);
  };

  /** @param {Prompt} prompt */
  const add = (prompt) => store.change({ type: 'add-prompt', prompt: { ...prompt, id: crypto.randomUUID() } });

  return (
    <section aria-labelledby="restore-title">
      <h2 id="restore-title">Restore posts from a file</h2>
      <p>Choose a JSON file that was saved here or in version 0.11. Its posts are added with your favourites, kept marks and topics. Nothing you have is removed, and no post is added twice.</p>
      <input ref={input} type="file" accept=".json,application/json" hidden onChange={({ currentTarget }) => {
        const [file] = currentTarget.files ?? [];
        if (file) restore(file);
        currentTarget.value = ''; // so that the same file can be chosen again
      }} />
      <Button icon="upload" aria-disabled={progress !== undefined} onClick={() => progress || input.current?.click()}>Choose a file…</Button>
      {progress && (progress.total
        ? <p class="export-progress"><progress aria-label="Restoring posts" max={progress.total} value={progress.done} /> {count(progress.done)} of {counted(progress.total, 'post')}. Keep the panel open.</p>
        : <p>Reading the file…</p>)}
      <p class="export-message" role="status">{message}</p>
      {isOldFile && <p>The file is from version 0.11. It has the posts that were listed when it was saved, not those a prompt or an ignore list was hiding. Your ignore lists, added sites and other prompts are not in it either.</p>}
      {message && collected > MAXIMUM_COLLECTED && <p>You now have {counted(collected, 'post')}, and there is room for {count(MAXIMUM_COLLECTED)}. The others will be deleted within a day. {whatGoesFirst(collected)} To have a copy of all, save the whole collection as JSON now.</p>}
      {offered.length > 0 && (
        <>
          <p>The file also has {counted(offered.length, 'prompt')} that you do not have here:</p>
          <ul class="export-prompts">
            {offered.map((prompt) => (
              <li key={prompt.id}>
                <span><strong>{promptName(prompt)}</strong>{prompt.name && <span class="quiet">{prompt.text}</span>}{!prompt.enabled && <span class="quiet">It was switched off. After adding it you can switch it on under Prompts.</span>}</span>
                <Button icon={isKnown(prompt) ? 'check' : 'plus'} aria-disabled={isKnown(prompt)} aria-label={`${isKnown(prompt) ? 'Added' : 'Add'}: ${promptName(prompt)}`} onClick={() => isKnown(prompt) || add(prompt)}>{isKnown(prompt) ? 'Added' : 'Add'}</Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/**
 * @param {Store} store
 * @param {import('../../lib/messages.js').RestoredPost[]} posts
 * @param {(progress: { done: number, total: number }) => void} onProgress
 * @returns {Promise<number>} how many were not there yet
 */
async function restorePosts(store, posts, onProgress) {
  let added = 0;
  for (let done = 0; done < posts.length; done += MAXIMUM_RESTORED) {
    onProgress({ done, total: posts.length });
    const answer = await store.ask(MESSAGE.RESTORE_POSTS, { posts: posts.slice(done, done + MAXIMUM_RESTORED) });
    if (!answer.ok) throw new NotRestored(`${answer.error} ${count(done)} of ${counted(posts.length, 'post')} were restored. Choose the same file again to restore the others.`);
    added += answer.added;
  }
  return added;
}

/**
 * Everything the panel can show, newest first: what was collected, also when a prompt or an ignore list hides it now,
 * and possible matches. A post that matched nothing and is only remembered for a while is not part of it.
 * @param {Study} study
 */
const wholeCollection = ({ posts, places, newestFirst }) => newestFirst.filter((i) => posts[i].collected || places[i] === PLACE.LIST || places[i] === PLACE.POSSIBLE);

/** What the whole collection has that is not in the list. @param {number[]} whole @param {Study} study */
function hiddenInWords(whole, { places }) {
  const say = (/** @type {string} */ place, /** @type {string} */ one, /** @type {string} */ many) => {
    const number = whole.filter((i) => places[i] === place).length;
    return number ? [counted(number, one, many)] : [];
  };
  const hidden = [
    ...say(PLACE.POSSIBLE, 'possible match', 'possible matches'),
    ...say(PLACE.EARLIER, 'post that no longer matches your prompts', 'posts that no longer match your prompts'),
    ...say(IGNORED, 'post hidden by an ignore list', 'posts hidden by an ignore list')
  ];
  return hidden.length ? `With ${hidden.join(', ')}.` : 'Everything you have collected.';
}

/** @param {Choices} choices */
const isStrongestFirst = ({ prompt, order }) => prompt !== null && order === 'strongest';

/** What narrows the list down, to follow the word "posts"; '' when nothing does. @param {Choices} choices @param {Study} study */
function filtersInWords(choices, { prompts }) {
  const prompt = prompts.find(({ id }) => id === choices.prompt);
  return [
    prompt && `matching “${promptName(prompt)}”`,
    choices.favourites && 'marked as favourites',
    choices.topic && (choices.topic === NO_TOPIC ? 'without a topic' : `with the topic ${topicName(choices.topic)}`),
    choices.site && `from ${siteName(choices.site)}`,
    choices.author && `by ${insideSentence(choices.author.name)}`,
    choices.words.trim() && `with the words “${choices.words.trim()}”`,
    prompt && (isStrongestFirst(choices) ? 'strongest match first' : 'newest first')
  ].filter(Boolean).join(', ');
}

/** Collects the pieces of a file. The browser draws and reacts in between. @param {Iterable<string>} pieces */
async function inTurns(pieces) {
  const collected = [];
  let since = performance.now();
  for (const piece of pieces) {
    collected.push(piece);
    if (performance.now() - since < LONGEST_TURN) continue;
    await new Promise((resolve) => setTimeout(resolve));
    since = performance.now();
  }
  return collected;
}

/**
 * Writes a file and hands it to the browser, which saves it like any download.
 * @param {typeof FILES[number]} file @param {import('../../lib/export/entry.js').Entry[]} entries @param {How} how
 * @returns {Promise<string>} its name
 */
async function saveFile({ extension, type, write }, entries, how) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(await inTurns(write(entries, how)), { type }));
  link.download = fileName(extension, entries.length, how.at);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  return link.download;
}

/** The browser does not tell a page whether a download was cancelled or found no space. @param {number} posts @param {string} name */
const handedOver = (posts, name) => `${counted(posts, 'post')} went to your browser as ${name}. Look into its downloads to see that the file is there.`;
