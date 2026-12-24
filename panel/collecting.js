/** Whether posts are collected at the moment, and what is in the way. Every part of the panel asks here, so that all say the same. Pure. */
import { collectingPrompts } from '../lib/matching/matching.js';

/** @typedef {import('../lib/messages.js').Status} Status */

/** The settings and posts of an older version are still to come, or could not be brought over. @param {Status|undefined} status */
export const isUpdateUnfinished = (status) => status?.upgrade.state === 'running' || status?.upgrade.state === 'failed';

/**
 * What keeps posts from being collected; '' = nothing.
 * @param {{ settings: import('../lib/settings/settings.js').Settings, status: Status|undefined }} facts
 * @returns {'no site'|'paused'|'update'|'disk'|'model'|''}
 */
export function obstacleTo({ settings, status }) {
  if (!settings.everySite && !settings.sites.some(({ enabled }) => enabled)) return 'no site';
  if (settings.paused) return 'paused';
  if (isUpdateUnfinished(status)) return 'update';
  if (status?.storeError) return 'disk';
  // Without a prompt that collects, every post is collected, and that needs no model.
  if (status?.model.state === 'failed' && collectingPrompts(settings).length) return 'model';
  return '';
}
