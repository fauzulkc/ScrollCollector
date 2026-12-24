/** What the panel says about second opinions. Every state has its own words, and none promises what cannot happen. Pure. */
import { counted } from '../format.js';

/** @typedef {import('../../lib/messages.js').Status} Status */
/** @typedef {import('../../lib/settings/settings.js').Settings} Settings */
/** @typedef {import('../../lib/settings/secrets.js').Provider} Service   one in the cloud */

/** `keys`: where a person makes a key. TypeSafe names its page in https://docs.typesafe.ai/introduction/quickstart. */
const SERVICES = Object.freeze({
  openai: { name: 'OpenAI', keys: 'https://platform.openai.com/api-keys' },
  jev: { name: 'Jev', keys: 'https://console.typesafe.ai/keys' }
});

/** @param {Service} service */
export const serviceName = (service) => SERVICES[service].name;
/** @param {Service} service */
export const keyPage = (service) => SERVICES[service].keys;

/**
 * Chrome's built-in model.
 * @param {Status['browser']} browser
 * @param {Settings} settings
 */
export function describeBrowserModel({ state, error }, { paused, secondOpinion }) {
  switch (state) {
    case 'unsupported': return 'Not available in this browser or on this computer.';
    case 'off': return 'It is not asked.';
    case 'downloadable': return 'Not on this computer yet. Chrome downloads several GB once; that goes on when you close this panel.';
    case 'downloading': return 'Chrome is downloading it. That goes on when you close this panel.';
    case 'failed': return `The last question was not answered. ${error}`;
    case 'ready':
      if (secondOpinion.cloud !== 'none') return `Ready, but not asked as long as ${serviceName(secondOpinion.cloud)} is chosen below.`;
      return paused ? 'Ready, but not asked while ScrollCollector is paused.' : 'Ready. It works on this computer; nothing is sent.';
  }
}

/** What keeps a cloud service from being asked, as the end of a sentence. @param {Service} service @param {Settings['secondOpinion']} secondOpinion */
const obstacles = (service, secondOpinion) => ({
  'no-key': `there is no key for ${serviceName(service)}.`,
  'no-access': `Chrome does not let ScrollCollector contact ${new URL(secondOpinion[service].address).hostname}.`,
  paused: `the ${counted(secondOpinion.perDay, 'question is', 'questions are')} used up.`
});

/**
 * The cloud service.
 * @param {Status['cloud']} cloud
 * @param {Settings} settings
 */
export function describeService({ state, provider, error }, { paused, secondOpinion }) {
  const { cloud: service, perDay } = secondOpinion;
  if (service === 'none') return 'No cloud service is asked.';
  if (provider !== service) return 'Checking…'; // the worker has not answered yet
  switch (state) {
    case 'no-key':
    case 'no-access': return `Nothing is sent, because ${obstacles(service, secondOpinion)[state]}`;
    case 'failed': return `The last question was not answered. ${error}`;
    default:
      if (perDay === 0) return 'Nothing is sent, because the limit is 0 questions a day.';
      if (state === 'paused') return `Nothing more is sent today: ${obstacles(service, secondOpinion).paused} Possible matches collected until tomorrow are not asked about later either.`;
      return paused ? 'Ready, but nothing is sent while ScrollCollector is paused.' : `Ready. ${serviceName(service)} is asked about new possible matches.`;
  }
}

/**
 * For the Posts page: why possible matches get no second opinion, '' as long as they can. Nobody is missed when no cloud
 * service was chosen, or when the person allows it no questions.
 * @param {Status|null|undefined} status
 * @param {Settings} settings
 */
export function whyNobodyIsAsked(status, { secondOpinion }) {
  const { cloud: service, perDay } = secondOpinion;
  if (!status || service === 'none' || perDay === 0 || status.cloud.provider !== service) return '';
  const { state, error } = status.cloud;
  switch (state) {
    case 'no-key':
    case 'no-access': return `Second opinions have stopped: ${obstacles(service, secondOpinion)[state]}`;
    case 'paused': return `Second opinions have stopped for today: ${obstacles(service, secondOpinion).paused}`;
    // After a single answer that nobody can use the next post is asked about all the same, so this does not say "stopped".
    case 'failed': return `The last second opinion failed: ${firstSentence(error).replace(/^Your/, 'your')}`;
    default: return '';
  }
}

/** What went wrong, without what to do about it. The name of a model can have a full stop inside. @param {string} text */
const firstSentence = (text) => text.split(/(?<=\.) /, 1)[0];
