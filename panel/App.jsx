/** The frame of the panel: header, one line about anything that needs attention, and four pages. */
import { useState } from 'preact/hooks';
import { count, counted } from './format.js';
import { ExportPage } from './pages/ExportPage.jsx';
import { PostsPage } from './pages/PostsPage.jsx';
import { PromptsPage } from './pages/PromptsPage.jsx';
import { SettingsPage } from './pages/SettingsPage.jsx';
import { Welcome } from './pages/Welcome.jsx';
import { theme } from './theme.js';
import { Button, IconButton, Notices, useStore } from './ui.jsx';

/** @typedef {import('./store.js').Store} Store */
/** @typedef {'posts'|'prompts'|'export'|'settings'} PageName */
/** @typedef {{ store: Store, isShown: boolean, show: (page: PageName) => void }} PageProps */

/** @type {{ name: PageName, title: string, Page: import('preact').ComponentType<PageProps> }[]} */
const PAGES = [
  { name: 'posts', title: 'Posts', Page: PostsPage },
  { name: 'prompts', title: 'Prompts', Page: PromptsPage },
  { name: 'export', title: 'Export', Page: ExportPage },
  { name: 'settings', title: 'Settings', Page: SettingsPage }
];

/** @param {{ store: Store }} props */
export function App({ store }) {
  useStore(store);
  const [shown, setShown] = useState(/** @type {PageName} */ ('posts'));
  // A page stays in place once it was opened, so that its scroll position and half-written text are kept.
  const [opened, setOpened] = useState(/** @type {PageName[]} */ (['posts']));
  const show = (/** @type {PageName} */ page) => {
    setShown(page);
    if (!opened.includes(page)) setOpened([...opened, page]);
  };

  if (store.state === 'open' && !store.settings.hasStarted) return <><Header store={store} /><Welcome store={store} /><Notices store={store} /></>;
  return (
    <>
      <Header store={store} />
      <Attention store={store} show={show} />
      <Tabs shown={shown} show={show} posts={store.state === 'open' ? store.view.all : undefined} />
      {PAGES.filter(({ name }) => opened.includes(name)).map(({ name, Page }) => (
        <div key={name} id={`page-${name}`} class={`page page-${name}`} role="tabpanel" aria-labelledby={`tab-${name}`} hidden={shown !== name}>
          {store.state === 'open' ? <Page store={store} isShown={shown === name} show={show} /> : store.state === 'opening' ? <p class="empty">Opening your collection…</p> : null}
        </div>
      ))}
      <Notices store={store} />
    </>
  );
}

/** @param {{ store: Store }} props */
function Header({ store }) {
  const { paused, hasStarted } = store.settings;
  const isDark = theme(store.settings.theme) === 'dark';
  return (
    <header class="header">
      <h1>ScrollCollector</h1>
      {hasStarted && (
        <button type="button" class="reading-state" aria-pressed={paused} title={paused ? 'Start reading pages again' : 'Stop reading pages for now'} onClick={() => store.change({ type: 'set', name: 'paused', value: !paused })}>
          <span class={`dot ${paused ? 'is-paused' : 'is-on'}`} aria-hidden="true" />
          {paused ? 'Paused' : 'Collecting'}
        </button>
      )}
      <IconButton icon={isDark ? 'sun' : 'moon'} label={isDark ? 'Use light colours' : 'Use dark colours'} onClick={() => store.change({ type: 'set', name: 'theme', value: isDark ? 'light' : 'dark' })} />
    </header>
  );
}

/** The one thing that matters most right now, if anything does. @param {{ store: Store, show: PageProps['show'] }} props */
function Attention({ store, show }) {
  const { status, settings } = store;
  if (store.state === 'failed') return <p class="attention is-serious" role="alert">Your collection could not be opened: {store.error} Close this panel and open it again.</p>;
  if (!status) return null;
  if (status.upgrade.state === 'running') return <p class="attention" role="status">Bringing your posts over from the last version…</p>;
  if (status.upgrade.state === 'failed') return <p class="attention is-serious" role="alert">{status.upgrade.error} Nothing was deleted; it is tried again when the browser starts.</p>;
  if (status.model.state === 'failed') return <p class="attention is-serious" role="alert">{status.model.error} New posts are not compared with your prompts until it works.</p>;
  if (settings.paused) return <p class="attention" role="status">Paused: nothing is read or collected. <Button onClick={() => store.change({ type: 'set', name: 'paused', value: false })}>Continue</Button></p>;
  if (status.unread > 0) return <p class="attention" role="status">Reading {counted(status.unread, 'stored post')} with the new model. You can use the panel meanwhile.</p>;
  if (status.troubledSites.length) return <p class="attention" role="status">Posts on {status.troubledSites.join(', ')} cannot be read at the moment. The site has probably changed its pages. <Button onClick={() => show('settings')}>Sites</Button></p>;
  return null;
}

/** @param {{ shown: PageName, show: PageProps['show'], posts: number|undefined }} props */
function Tabs({ shown, show, posts }) {
  /** @param {KeyboardEvent} event */
  const onKeyDown = (event) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    const next = PAGES[(PAGES.findIndex(({ name }) => name === shown) + step + PAGES.length) % PAGES.length].name;
    show(next);
    document.getElementById(`tab-${next}`)?.focus();
    event.preventDefault();
  };
  return (
    <div class="tabs" role="tablist" onKeyDown={onKeyDown}>
      {PAGES.map(({ name, title }) => (
        <button key={name} type="button" id={`tab-${name}`} class="tab" role="tab" aria-selected={shown === name} aria-controls={`page-${name}`} tabIndex={shown === name ? 0 : -1} onClick={() => show(name)}>
          {title}{name === 'posts' && posts !== undefined && <span class="tab-count">{count(posts)}</span>}
        </button>
      ))}
    </div>
  );
}
