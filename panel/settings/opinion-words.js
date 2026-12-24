/** What the Settings page says about second opinions. Every state has its own words, and none promises what cannot happen. Pure. */
import { count } from '../format.js';

/** @typedef {import('../../lib/messages.js').Status} Status */
/** @typedef {import('../../lib/settings/settings.js').Settings} Settings */
/** @typedef {import('../../lib/settings/secrets.js').Provider} Service   one in the cloud */

const SERVICE_NAMES = Object.freeze({ openai: 'OpenAI', jev: 'Jev' });

/** @param {Service} service */
export const serviceName = (service) => SERVICE_NAMES[service];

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

/**
 * The cloud service.
 * @param {Status['cloud']} cloud
 * @param {Settings} settings
 */
export function describeService({ state, provider, error }, { paused, secondOpinion }) {
  if (secondOpinion.cloud === 'none') return 'No cloud service is asked.';
  if (provider !== secondOpinion.cloud) return 'Checking…'; // the worker has not answered yet
  const name = serviceName(secondOpinion.cloud);
  const { hostname } = new URL(secondOpinion[secondOpinion.cloud].address);
  switch (state) {
    case 'no-key': return `Nothing is sent, because there is no key for ${name}.`;
    case 'no-access': return `Nothing is sent, because Chrome does not let ScrollCollector contact ${hostname}.`;
    case 'failed': return `The last question was not answered. ${error}`;
    default:
      if (secondOpinion.perDay === 0) return 'Nothing is sent, because the limit is 0 questions a day.';
      if (state === 'paused') return `Nothing more is sent today: the ${count(secondOpinion.perDay)} questions are used up.`;
      return paused ? 'Ready, but nothing is sent while ScrollCollector is paused.' : `Ready. ${name} is asked about new possible matches.`;
  }
}
