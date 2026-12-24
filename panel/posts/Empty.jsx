import { collectingPrompts } from '../../lib/matching/matching.js';
import { isUpdateUnfinished, obstacleTo } from '../collecting.js';
import { counted, promptName, siteName } from '../format.js';
import { Button } from '../ui.jsx';
import { hasFilters, NO_FILTERS } from './choices.js';

/** @typedef {import('../store.js').Store} Store */
/** `way`: a button that leads out of it. @typedef {{ title: string, text: string, way?: { label: string, to: 'filters'|'prompts'|'settings' } }} Emptiness */

const SEE_BELOW = 'There are possible matches below.';
const NOTHING_COMES = 'Nothing is collected at the moment.';

/** Stands where the posts would be. @param {{ store: Store, show: import('../App.jsx').PageProps['show'] }} props */
export function Empty({ store, show }) {
  const { title, text, way } = whyEmpty(store);
  return (
    <div class={`nothing${isUpdateUnfinished(store.status) ? ' opening' : ''}`}>
      <h2>{title}</h2>
      {text !== '' && <p>{text}</p>}
      {way && <Button onClick={() => (way.to === 'filters' ? store.choose(NO_FILTERS) : show(way.to))}>{way.label}</Button>}
    </div>
  );
}

/** Why no post is listed, and what helps. @param {Pick<Store, 'posts'|'view'|'choices'|'settings'|'status'>} store @returns {Emptiness} */
export function whyEmpty({ posts, view, choices, settings, status }) {
  const isCollecting = !obstacleTo({ settings, status });
  if (!posts.length) return nothingYet(settings, status);
  if (hasFilters(choices)) return { ...nothingFits(view, choices), way: { label: 'Clear filters', to: 'filters' } };
  const prompt = settings.prompts.find(({ id }) => id === choices.prompt);
  if (prompt) return withoutMatch(prompt, view, status?.unread ?? 0, isCollecting);
  if (view.ignored) return { title: `${counted(view.ignored, 'post')} ${view.ignored === 1 ? 'is' : 'are'} hidden`, text: `Your ignore lists hide ${view.ignored === 1 ? 'it' : 'them'}.`, way: { label: 'See the ignore lists', to: 'settings' } };
  if (view.possible.length) return { title: 'No sure match yet', text: SEE_BELOW };
  if (view.earlier.length) return { title: 'No match yet', text: isCollecting ? 'Posts that match your prompts appear here while you scroll.' : NOTHING_COMES };
  return nothingYet(settings, status);
}

/** @param {import('../view.js').View} view @param {import('../view.js').Choices} choices */
function nothingFits({ possible, ignored }, { words }) {
  const title = words.trim() ? `Nothing found for “${words.trim()}”` : 'No post fits these filters';
  if (possible.length) return { title, text: SEE_BELOW };
  if (ignored) return { title, text: `Your ignore lists hide ${counted(ignored, 'post')} that would fit.` };
  return { title, text: words.trim() ? 'A post has to contain all of these words, in any order.' : '' };
}

/** @param {import('../../lib/settings/settings.js').Prompt} prompt @param {import('../view.js').View} view @param {number} unread @param {boolean} isCollecting @returns {Emptiness} */
function withoutMatch(prompt, { possible }, unread, isCollecting) {
  const name = `“${promptName(prompt)}”`;
  if (unread) return { title: 'Still reading', text: `${counted(unread, 'post')} ${unread === 1 ? 'has' : 'have'} not been compared with ${name} yet. Matches appear here.` };
  if (possible.length) return { title: `No sure match for ${name} yet`, text: SEE_BELOW };
  if (!prompt.collects) return { title: `No match for ${name} yet`, text: 'This prompt only sorts: it looks for matches among the posts that other prompts collect.' };
  return { title: `No match for ${name} yet`, text: isCollecting ? 'Posts that match appear here while you scroll.' : NOTHING_COMES };
}

/** @param {import('../../lib/settings/settings.js').Settings} settings @param {Store['status']} status @returns {Emptiness} */
function nothingYet(settings, status) {
  const title = 'Nothing collected yet';
  switch (obstacleTo({ settings, status })) {
    case 'no site': return { title: 'No site is switched on', text: 'Choose where posts are collected.', way: { label: 'Choose sites', to: 'settings' } };
    case 'paused': return { title, text: 'Nothing is read while it is paused.' };
    case 'update': return status?.upgrade.state === 'running'
      ? { title: 'Your posts are on their way', text: 'They are being brought over from the last version.' }
      : { title: 'Your posts are not here yet', text: 'They could not be brought over from the last version.' };
    case 'disk': return { title, text: 'New posts cannot be stored at the moment.' };
    case 'model': return { title, text: 'Your prompts need the model on this computer, and it could not be started.' };
  }
  const sites = settings.sites.filter(({ enabled }) => enabled).map(({ host }) => siteName(host));
  const others = sites.length - 3;
  const where = sites.length ? [...sites.slice(0, 3), ...(others > 0 ? [counted(others, 'other site')] : [])].join(', ').replace(/, ([^,]*)$/, ' or $1') : 'any website';
  if (collectingPrompts(settings).length) return { title, text: `Open ${where} and scroll. Posts that match your prompts appear here.` };
  return { title, text: `Open ${where} and scroll. Every post you see appears here, unless a prompt says what you are looking for.`, way: { label: 'Write a prompt', to: 'prompts' } };
}
