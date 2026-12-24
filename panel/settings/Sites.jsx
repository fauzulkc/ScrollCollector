/** Which websites are read: the default ones, those the person added, or all of them. */
import { useMemo, useState } from 'preact/hooks';
import { UNDO_SECONDS } from '../../lib/messages.js';
import { DEFAULT_SITES, EVERY_PAGE, isReadable, isWithin, pagesOf, siteOf } from '../../lib/sites.js';
import { siteName } from '../format.js';
import { Button, Dialog, IconButton } from '../ui.jsx';
import { askFor, EVERYWHERE, giveEverythingBack, giveSiteBack, useAccess } from './access.js';
import { readSite } from './entries.js';
import { serviceName } from './opinion-words.js';
import { Section, Setting, TextForm } from './parts.jsx';

/** @typedef {import('../store.js').Store} Store */

/** @param {{ store: Store }} props */
export function Sites({ store }) {
  const { settings, study } = store;
  const access = useAccess(store);
  const sitesWithPosts = useMemo(() => [...new Set(study.posts.map(({ site }) => site))], [study]);

  /** @param {string} text */
  const add = async (text) => {
    const { value, problem } = readSite(text);
    if (!value) return problem;
    const host = siteOf(value); // m.facebook.com is read with Facebook
    const listed = settings.sites.find((site) => site.host === host);
    if (listed) return `${siteName(host)} is on the list already${listed.enabled ? '' : ', but switched off'}.`;
    if (!(await askFor(store, pagesOf(host)))) return `${host} was not added, because Chrome did not get your permission. Press Add to be asked again.`;
    const answer = await store.change({ type: 'set-site', host, enabled: true });
    if (!answer.ok) {
      await giveSiteBack(store, host);
      return answer.error;
    }
    store.notify(`${host} was added to your sites.`);
  };

  return (
    <Section title="Sites" intro="Posts are read on these sites while you scroll.">
      <ul>
        {settings.sites.map((site) => (
          <Site key={site.host} store={store} {...site} isBlocked={access.get(site.host) === false} hasPosts={sitesWithPosts.some((from) => isWithin(from, siteOf(site.host)))} />
        ))}
      </ul>
      <TextForm label="Add a site" button="Add" placeholder="example.com" help="Articles, lists of stories and discussions are read there. Chrome asks for your permission first." submit={add} />
      <EveryWebsite store={store} isAllowed={access.get(EVERYWHERE)} />
    </Section>
  );
}

/** @param {{ store: Store, host: string, enabled: boolean, isBlocked: boolean, hasPosts: boolean }} props */
function Site({ store, host, enabled, isBlocked, hasPosts }) {
  const { ignored } = store.settings;
  const name = siteName(host);
  const isAdded = !DEFAULT_SITES.some((site) => site.host === host);
  const ignoredAs = ignored.sites.find((entry) => isWithin(host, entry));

  /** @param {boolean} wanted */
  const turn = async (wanted) => {
    if (wanted && !(await askFor(store, pagesOf(host)))) store.notify(`${name} stays off, because Chrome did not get your permission.`);
    else store.change({ type: 'set-site', host, enabled: wanted });
  };
  const allow = async () => {
    if (!(await askFor(store, pagesOf(host)))) store.notify(`${name} is still not read, because Chrome did not get your permission.`);
    else store.notify(`ScrollCollector may read ${name} now.`);
  };
  const remove = async () => {
    if (!(await store.change({ type: 'remove-site', host })).ok) return;
    await giveSiteBack(store, host);
    store.notify(`${host} was removed from the list. ${isReadable(host, store.settings) ? 'It is still read, because another switch here covers it.' : 'Posts you collected there stay.'}`, { label: 'Undo', run: undo }, UNDO_SECONDS);
  };
  const undo = async () => {
    if (await askFor(store, pagesOf(host))) store.change({ type: 'set-site', host, enabled });
  };

  /** The most important thing there is to say about the site, if anything. */
  const state = !enabled ? {}
    : isBlocked ? { isCaution: true, note: 'Chrome does not let ScrollCollector read this site.', children: <Button aria-label={`Allow ${name}`} onClick={allow}>Allow</Button> }
    : ignoredAs ? { isCaution: true, note: `You ignore ${ignoredAs}, so nothing is collected here.`, children: <Button aria-label={`Stop ignoring ${ignoredAs}`} onClick={() => store.change({ type: 'stop-ignoring', list: 'sites', value: ignoredAs })}>Stop ignoring</Button> }
    : store.status?.troubledSites.some((troubled) => isWithin(troubled, host)) ? { isCaution: true, note: 'Its posts cannot be read at the moment. The site has probably changed its pages, and this extension needs an update.' }
    : isAdded && !hasPosts ? { note: 'Nothing from here is in your collection yet.' }
    : {};
  return (
    <li>
      <Setting label={name} checked={enabled} onChange={turn} aside={isAdded && <IconButton icon="trash" label={`Remove ${host}`} onClick={remove} />} {...state} />
    </li>
  );
}

/** @param {{ store: Store, isAllowed: boolean|undefined }} props */
function EveryWebsite({ store, isAllowed }) {
  const { everySite, secondOpinion } = store.settings;
  const [isAsking, setIsAsking] = useState(false);
  const start = async () => {
    if (await askFor(store, EVERY_PAGE)) store.change({ type: 'set', name: 'everySite', value: true });
    else store.notify('Only the sites on your list are read, because Chrome did not get your permission for every website.');
  };
  // Switching this off does not give Chrome's access back: that needs a restart (access.js). Older versions had it, too.
  const state = everySite && isAllowed === false ? { isCaution: true, note: 'Chrome does not allow it, so only the sites on your list are read.', children: <Button aria-label="Allow every website" onClick={() => setIsAsking(true)}>Allow</Button> }
    : everySite ? { note: 'Every page you open is read, except on sites that are switched off above or ignored.' }
    : isAllowed ? { note: 'Only the sites above are read, but Chrome still allows every website. If you give that back, this panel closes, and what you added yourself needs your permission again.', children: <Button aria-label="Give back the access to every website" onClick={() => giveEverythingBack(store)}>Give it back</Button> }
    : { note: 'Also reads every other page you open, your bank and your mail included.' };
  return (
    <>
      <Setting label="Every website" checked={everySite} onChange={(wanted) => (wanted ? setIsAsking(true) : store.change({ type: 'set', name: 'everySite', value: false }))} {...state} />
      {isAsking && (
        <Dialog title="Read every website?" confirm="Read every website" danger onConfirm={start} onClose={() => setIsAsking(false)}>
          <p>ScrollCollector then reads every page you open, except on sites that are switched off or ignored. That includes your bank, your mail, your doctor and private messages.</p>
          <p>What it collects there is stored on this computer, and anybody who can open your browser can read it.{secondOpinion.cloud !== 'none' && ` Possible matches are also sent to ${serviceName(secondOpinion.cloud)}.`}</p>
        </Dialog>
      )}
    </>
  );
}
