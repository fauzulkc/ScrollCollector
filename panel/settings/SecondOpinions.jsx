/** Who is asked when a post only possibly matches: Chrome's built-in model, or one cloud service the person chose. */
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import { MESSAGE } from '../../lib/messages.js';
import { startDownload } from '../../lib/opinions/browser.js';
import { originOf } from '../../lib/opinions/opinion.js';
import { CLOUD_PROVIDERS, defaultSettings, MAXIMUM_PER_DAY, serviceAddress } from '../../lib/settings/settings.js';
import { count, counted } from '../format.js';
import { Button, Dialog } from '../ui.jsx';
import { askFor, giveBack } from './access.js';
import { describeBrowserModel, describeService, keyPage, serviceName } from './opinion-words.js';
import { Choice, Fold, Problem, Section, Setting, TextForm } from './parts.jsx';

/** @typedef {import('../store.js').Store} Store */
/** @typedef {import('./opinion-words.js').Service} Service */
/** @typedef {import('../../lib/messages.js').Status} Status */

const BROWSER_MODEL = "Chrome's built-in model";
/** Chrome tells nobody that its download is done, so it is looked up again after this many milliseconds. */
const LOOK_AGAIN = 10_000;

/** @param {{ store: Store }} props */
export function SecondOpinions({ store }) {
  const { status } = store;
  return (
    <Section title="Second opinions" intro="When a post only possibly matches a prompt, a larger model can read it again and decide.">
      {status ? (
        <>
          {status.waiting > 0 && <p>{counted(status.waiting, 'possible match waits', 'possible matches wait')} for an answer.</p>}
          <BrowserModel store={store} browser={status.browser} />
          <CloudService store={store} status={status} />
        </>
      ) : <p class="quiet">Checking…</p>}
    </Section>
  );
}

/** @param {{ store: Store, browser: Status['browser'] }} props */
function BrowserModel({ store, browser }) {
  const { settings } = store;
  const [progress, setProgress] = useState(/** @type {number|undefined} */ (undefined)); // from 0 to 1 while a download is followed
  const [problem, setProblem] = useState('');
  const test = useTest(store, 'browser', BROWSER_MODEL, browser);
  const lookAgain = () => store.ask(MESSAGE.BROWSER_MODEL_CHANGED);

  /** Starts the download, or follows one that is under way. */
  const download = async () => {
    setProblem('');
    setProgress(0);
    const finished = startDownload(/** @type {any} */ (window).LanguageModel, setProgress);
    lookAgain();
    await finished.catch((error) => setProblem(error.message));
    setProgress(undefined);
    lookAgain();
  };
  useEffect(() => {
    if (browser.state !== 'downloading') return undefined;
    // Chrome shows the progress only shortly after a click, for example the one that opened this page.
    if (progress === undefined && navigator.userActivation.isActive) download();
    const timer = setInterval(lookAgain, LOOK_AGAIN);
    return () => clearInterval(timer);
  }, [browser.state]);

  const note = describeBrowserModel(browser, settings);
  if (browser.state === 'unsupported') return <div class="setting"><p>{BROWSER_MODEL}</p><p class="quiet">{note}</p></div>;
  const isReady = browser.state === 'ready' || browser.state === 'failed';
  return (
    <>
      <Setting label={BROWSER_MODEL} checked={settings.secondOpinion.browser} onChange={(value) => store.change({ type: 'set-second-opinion', value: { browser: value } })} note={note} isCaution={browser.state === 'failed'}>
        {isReady ? test.button
          : progress !== undefined ? <div class="download"><progress value={progress} aria-label={`Download of ${BROWSER_MODEL}`} /> {Math.round(progress * 100)} %</div>
          : browser.state === 'downloadable' && <Button icon="download" onClick={download}>Download</Button>}
      </Setting>
      <Problem>{problem}</Problem>
      {test.result}
    </>
  );
}

/** @param {{ store: Store, status: Status }} props */
function CloudService({ store, status }) {
  const { settings } = store;
  const { secondOpinion } = settings;
  const { cloud } = secondOpinion;
  /** What Chrome has to allow for a service, '' for none. @param {Service|'none'} service */
  const originFor = (service) => (service === 'none' ? '' : originOf(secondOpinion[service].address));

  /** @param {string} id */
  const choose = async (id) => {
    const wanted = /** @type {Service|'none'} */ (id);
    if (wanted !== 'none' && !(await askFor(store, [originFor(wanted)]))) {
      store.notify(`${serviceName(wanted)} was not chosen, because Chrome did not get your permission to contact it.`);
      return;
    }
    const answer = await store.change({ type: 'set-second-opinion', value: { cloud: wanted } });
    if (answer.ok && cloud !== 'none' && originFor(cloud) !== originFor(wanted)) await giveBack(store, [originFor(cloud)]);
  };

  return (
    <>
      <Choice label="Cloud service" choices={[{ id: 'none', label: 'None' }, ...CLOUD_PROVIDERS.map((id) => ({ id, label: serviceName(id) }))]} chosen={cloud} onPick={choose} />
      <div class="note">
        <p class={cloud !== 'none' && ['no-key', 'no-access', 'failed'].includes(status.cloud.state) ? 'is-caution' : 'quiet'} role="status">{describeService(status.cloud, settings)}</p>
        {status.cloud.state === 'no-access' && cloud !== 'none' && <Button aria-label={`Allow contacting ${serviceName(cloud)}`} onClick={() => askFor(store, [originFor(cloud)])}>Allow</Button>}
      </div>
      <p class="quiet">A cloud service gets your prompt and the text of a possible match, the author's name only if you say so, and charges you for every question. E-mail addresses and phone numbers are taken out first where they are recognised. Only posts collected from then on are sent.</p>
      {CLOUD_PROVIDERS.filter((service) => status.keys[service].set).map((service) => <SavedKey key={service} store={store} service={service} ending={status.keys[service].ending} />)}
      {cloud !== 'none' && <ServiceSettings key={cloud} store={store} service={cloud} status={status} />}
    </>
  );
}

/** @param {{ store: Store, service: Service, status: Status }} props */
function ServiceSettings({ store, service, status }) {
  const { secondOpinion } = store.settings;
  const { address, model } = secondOpinion[service];
  const name = serviceName(service);
  const hasKey = status.keys[service].set;
  const test = useTest(store, service, name, status.cloud);

  // Each of these answers with the reason why something was not saved.
  /** @param {Partial<import('../../lib/settings/settings.js').SecondOpinion>} value */
  const save = async (value) => {
    const answer = await store.change({ type: 'set-second-opinion', value });
    if (!answer.ok) return answer.error;
    store.notify('Saved.');
  };
  /** @param {string} value */
  const saveKey = async (value) => {
    if (!value) return 'Paste the key first.';
    const answer = await store.ask(MESSAGE.SET_KEY, { provider: service, value });
    test.forget();
    if (!answer.ok) return answer.error;
    store.notify(`The ${name} key is saved.`);
  };
  /** @param {string} text */
  const savePerDay = async (text) => {
    const perDay = Number(text.replace(/[,\s]/g, ''));
    if (!text || !Number.isInteger(perDay) || perDay < 0 || perDay > MAXIMUM_PER_DAY) return `Type a whole number from 0 to ${count(MAXIMUM_PER_DAY)}.`;
    return save({ perDay });
  };
  /** @param {string} text   '' = the address of the service itself */
  const saveAddress = async (text) => {
    const wanted = text ? serviceAddress(text) : defaultSettings().secondOpinion[service].address;
    if (!wanted) return 'The address has to begin with https://, or with http://localhost for a program on this computer.';
    if (!(await askFor(store, [originOf(wanted)]))) return 'The address was not changed, because Chrome did not get your permission to contact it.';
    const problem = await save({ [service]: { model, address: wanted } });
    if (!problem && originOf(wanted) !== originOf(address)) await giveBack(store, [originOf(address)]);
    return problem;
  };

  const keyLink = <a href={keyPage(service)} target="_blank" rel="noreferrer">Get a key at {new URL(keyPage(service)).hostname}</a>;
  return (
    <>
      <TextForm label={`${name} key`} type="password" button="Save" help={<>{hasKey ? 'Paste another one to replace it.' : 'It is stored on this computer, and only its ending is ever shown again.'} {keyLink}</>} submit={saveKey} />
      {hasKey && <>{test.button}{test.result}</>}
      <TextForm label="Most questions a day" button="Save" value={String(secondOpinion.perDay)} help={`${counted(status.cloud.usedToday, 'question')} asked today, tests included.`} submit={savePerDay} />
      <Setting label="Also send the author's name" checked={secondOpinion.sendAuthor} onChange={(sendAuthor) => store.change({ type: 'set-second-opinion', value: { sendAuthor } })} />
      <Fold level="h3" title="More" summary="address and model">
        <TextForm label="Address" button="Save" value={address} help="Your key and the questions are sent there. Leave it empty for the usual address." submit={saveAddress} />
        <TextForm label="Model" button="Save" value={model} help={`Its name as ${name} writes it. Leave it empty for the usual model.`} submit={async (text) => save({ [service]: { address, model: text || defaultSettings().secondOpinion[service].model } })} />
      </Fold>
    </>
  );
}

/** All the panel knows of a key: that there is one, and how it ends. @param {{ store: Store, service: Service, ending: string }} props */
function SavedKey({ store, service, ending }) {
  const name = serviceName(service);
  const [isAsking, setIsAsking] = useState(false);
  const remove = async () => {
    if ((await store.command(MESSAGE.SET_KEY, { provider: service, value: '' })).ok) store.notify(`The ${name} key was removed.`);
  };
  return (
    <div class="line">
      <span>A key for {name} is saved{ending && `; it ends in ${ending}`}.</span>
      <Button aria-label={`Remove the ${name} key`} onClick={() => setIsAsking(true)}>Remove</Button>
      {isAsking && (
        <Dialog title={`Remove the ${name} key?`} confirm="Remove" danger onConfirm={remove} onClose={() => setIsAsking(false)}>
          <p>ScrollCollector forgets it, and nothing more is sent to {name}. The key itself stays valid until you delete it there.</p>
        </Dialog>
      )}
    </div>
  );
}

const NO_RESULT = { about: '', kind: '', text: '' };

/**
 * Asks one invented question. The answer is about the settings and the key of that moment: it goes away when they change.
 * The state of the service stands above it, and what that says already is not said again.
 * @param {Store} store
 * @param {'browser'|Service} provider
 * @param {string} name
 * @param {{ state: string, error: string }} service   what the worker says about it
 */
function useTest(store, provider, name, { state, error }) {
  const about = JSON.stringify([store.settings.secondOpinion, store.status?.keys]);
  const [test, setTest] = useState(NO_RESULT);
  const { kind, text } = test.about === about ? test : NO_RESULT;
  /** Whether the state gives this reason too. It can add that the service is tried again. @param {string} reason */
  const isKnown = (reason) => state === 'failed' && error.startsWith(reason);

  // The state arrives a moment after the answer. A result that it does not agree with then is an old one. "Paused" says
  // nothing about that: the test may have been the last question of the day.
  useLayoutEffect(() => {
    if (state === 'paused') return;
    setTest((latest) => (latest.kind === 'quiet' || (latest.kind === 'good' ? state === 'ready' : isKnown(latest.text)) ? latest : NO_RESULT));
  }, [state, error]);

  const run = async () => {
    if (kind === 'quiet') return; // still waiting
    const started = { about, kind: 'quiet', text: 'Waiting for an answer…' };
    setTest(started);
    const answer = await store.ask(MESSAGE.TEST_PROVIDER, { provider });
    const result = answer.ok ? { kind: 'good', text: `It works. ${name} answered in ${(answer.milliseconds / 1000).toFixed(1)} seconds.` } : { kind: 'problem', text: answer.error };
    setTest((latest) => (latest === started ? { about, ...result } : latest));
  };
  return {
    forget: () => setTest(NO_RESULT),
    button: <Button aria-label={`Test ${name}`} onClick={run}>Test</Button>,
    result: <p class={kind}><span role="status">{kind === 'problem' && isKnown(text) ? 'The test failed.' : text}</span>{kind === 'quiet' && <Seconds />}</p>
  };
}

/** Counts, so that nobody takes a slow service for a broken button. */
function Seconds() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((before) => before + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return <> {seconds} s</>;
}
