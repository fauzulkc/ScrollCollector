/** The frame of the panel: header, one line about anything that needs attention, and four pages. */
import { Component } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { isUpdateUnfinished, obstacleTo } from './collecting.js';
import { count, counted, listed, siteName } from './format.js';
import { ExportPage } from './pages/ExportPage.jsx';
import { PostsPage } from './pages/PostsPage.jsx';
import { PromptsPage } from './pages/PromptsPage.jsx';
import { SettingsPage } from './pages/SettingsPage.jsx';
import { Welcome } from './pages/Welcome.jsx';
import { theme } from './theme.js';
import { Button, Guard, IconButton, Notices, stepInRow, useStore } from './ui.jsx';
import { WhatChanged } from './WhatChanged.jsx';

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

/** Fewer stored posts than this are read in a second or two: a line about them would only flicker. */
const MANY_UNREAD = 100;
/** Ten thousand posts are opened within a second or two. After so many seconds something is wrong. */
const UNUSUALLY_LONG = 8;

/** @param {PageName} page */
const focusTab = (page) => document.getElementById(`tab-${page}`)?.focus();

/** Whatever happens, the panel is never empty. @param {{ store: Store }} props */
export const App = ({ store }) => (
  <Guard instead={<p class="empty" role="alert">The panel cannot be shown. Nothing was deleted. Close it and open it again. If that does not help, restart the browser.</p>}>
    <Panel store={store} />
  </Guard>
);

/** @param {{ store: Store }} props */
function Panel({ store }) {
  useStore(store);
  const [shown, setShown] = useState(/** @type {PageName} */ ('posts'));
  const [opened, setOpened] = useState(/** @type {PageName[]} */ (['posts']));
  const show = (/** @type {PageName} */ page) => {
    // Whatever led here may be on the page that goes away, and the focus with it.
    focusTab(page);
    setShown(page);
    if (!opened.includes(page)) setOpened([...opened, page]);
  };
  const { state, status, settings } = store;
  // Whoever has not begun, or has no posts, may have had the last version. Only the worker knows, and it is asked first.
  const isOpen = state === 'open' && (status !== undefined || (settings.hasStarted && store.posts.length > 0));
  const isBringing = isUpdateUnfinished(status);
  const isNew = isOpen && !settings.hasStarted && !isBringing;
  const hasNews = isOpen && settings.hasNews;
  // Both go away with the button that was pressed, and the focus with it.
  const asksFirst = isNew || hasNews;
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current && !asksFirst) focusTab(shown);
    asked.current = asksFirst;
  }, [asksFirst]);

  if (isNew) return <><Header store={store} /><Welcome store={store} /><Notices store={store} /></>;
  return (
    <>
      <Header store={store} />
      <Attention store={store} show={show} />
      {hasNews && <WhatChanged store={store} />}
      <Tabs shown={shown} show={show} posts={isOpen && !isBringing ? numberListed(store) : undefined} />
      {state !== 'failed' && !isOpen && !isBringing && <Opening />}
      {isOpen && PAGES.filter(({ name }) => opened.includes(name)).map(({ name, Page }) => (
        <Frame key={name} name={name} isShown={shown === name}><Page store={store} isShown={shown === name} show={show} /></Frame>
      ))}
      <Notices store={store} />
    </>
  );
}

/** How many posts the Posts page lists. When that cannot be worked out, the page itself says so. @param {Store} store */
function numberListed(store) {
  try {
    return store.view.list.length;
  } catch {
    return undefined;
  }
}

/** Stands where the pages will be, and does not promise them for ever. */
function Opening() {
  const [isLong, setIsLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setIsLong(true), UNUSUALLY_LONG * 1000);
    return () => clearTimeout(timer);
  }, []);
  return isLong
    ? <p class="empty" role="alert">Opening your collection takes unusually long. Close this panel and open it again. If that does not help, restart the browser.</p>
    : <p class="empty opening">Opening your collection…</p>;
}

/**
 * Keeps a page while another one is shown, so that its scroll position and half-written text stay. It is not drawn
 * again until somebody can see it. A page that cannot be drawn takes no other one with it, and is tried again when
 * somebody comes back to it.
 * @typedef {{ name: PageName, isShown: boolean, children: import('preact').ComponentChildren }} FrameProps
 */
/** @extends {Component<FrameProps>} */
class Frame extends Component {
  /** @param {FrameProps} next */
  shouldComponentUpdate(next) {
    return next.isShown || this.props.isShown;
  }

  /** @param {FrameProps} props */
  render({ name, isShown, children }) {
    const whatIsLeft = name === 'export' ? 'the other pages still work' : 'you can save your posts on the Export page';
    return (
      <div id={`page-${name}`} class={`page page-${name}`} role="tabpanel" aria-labelledby={`tab-${name}`} hidden={!isShown}>
        <Guard again={isShown} instead={<p class="empty" role="alert">This page cannot be shown. Nothing was deleted, and {whatIsLeft}. Close this panel and open it again.</p>}>{children}</Guard>
      </div>
    );
  }
}

/** @param {{ store: Store }} props */
function Header({ store }) {
  const { paused, hasStarted } = store.settings;
  const obstacle = obstacleTo(store);
  // Something else than the person's pause is in the way: the button cannot change that, and the line below says what.
  const isStuck = obstacle !== '' && obstacle !== 'paused';
  const isDark = theme(store.settings.theme) === 'dark';
  return (
    <header class="header">
      <h1>ScrollCollector</h1>
      {hasStarted && (
        <button type="button" id="reading-state" class="reading-state" aria-disabled={isStuck || undefined} tabIndex={isStuck ? -1 : undefined} title={isStuck ? undefined : paused ? 'Start reading pages again' : 'Stop reading pages for now'} onClick={() => isStuck || store.change({ type: 'set', name: 'paused', value: !paused })}>
          <span class={`dot${obstacle ? '' : ' is-on'}`} aria-hidden="true" />
          {isStuck ? 'Not collecting' : paused ? 'Paused' : 'Collecting'}
        </button>
      )}
      <IconButton icon={isDark ? 'sun' : 'moon'} label={isDark ? 'Use light colours' : 'Use dark colours'} onClick={() => store.change({ type: 'set', name: 'theme', value: isDark ? 'light' : 'dark' })} />
    </header>
  );
}

/** The one thing that matters most right now, if anything does. @param {{ store: Store, show: PageProps['show'] }} props */
function Attention({ store, show }) {
  const { status, settings } = store;
  const goOn = () => {
    // This line goes away with its button.
    document.getElementById('reading-state')?.focus();
    store.change({ type: 'set', name: 'paused', value: false });
  };
  // First, because the collection cannot be opened either when there is no space for it.
  if (status?.upgrade.state === 'failed') return <p class="attention is-serious" role="alert">{status.upgrade.error} Nothing was deleted, and it is tried again by itself.</p>;
  if (store.state === 'failed') return <p class="attention is-serious" role="alert">Your collection could not be opened. Close this panel and open it again. If that does not help, see whether this computer has free space left, and restart the browser.</p>;
  if (status?.upgrade.state === 'running') return <p class="attention opening" role="status">Bringing your posts over from the last version…</p>;
  if (status?.storeError) return <p class="attention is-serious" role="alert">{status.storeError} Nothing was deleted, and it is tried again by itself.</p>;
  if (status?.model.state === 'failed') return <p class="attention is-serious" role="alert">{status.model.error} New posts are not compared with your prompts until it works.</p>;
  if (obstacleTo(store) === 'no site') return <p class="attention" role="status">No site is switched on, so nothing is collected. <Button onClick={() => show('settings')}>Choose sites</Button></p>;
  if (settings.paused) return <p class="attention" role="status">Paused: nothing is read or collected. <Button onClick={goOn}>Continue</Button></p>;
  if (!status) return null;
  if (status.unread >= MANY_UNREAD) return <p class="attention">Reading {counted(status.unread, 'stored post')}. You can use the panel meanwhile.</p>;
  if (status.troubledSites.length) return <p class="attention" role="status">Posts on {listed(status.troubledSites.map(siteName))} cannot be read at the moment. The site has probably changed its pages. <Button onClick={() => show('settings')}>Sites</Button></p>;
  return null;
}

/** @param {{ shown: PageName, show: PageProps['show'], posts: number|undefined }} props   `posts`: how many the Posts page lists */
const Tabs = ({ shown, show, posts }) => (
  <div class="tabs" role="tablist" onKeyDown={(event) => stepInRow(event)?.click()}>
    {PAGES.map(({ name, title }) => (
      <button key={name} type="button" id={`tab-${name}`} class="tab" role="tab" aria-selected={shown === name} aria-controls={`page-${name}`} tabIndex={shown === name ? 0 : -1} onClick={() => show(name)}>
        {title}{name === 'posts' && posts !== undefined && <span class="tab-count">{count(posts)}</span>}
      </button>
    ))}
  </div>
);
