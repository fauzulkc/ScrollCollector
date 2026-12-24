/** The only place that writes settings. Changes are applied one after the other (lib/settings/changes.js). */
import { MESSAGE } from '../lib/messages.js';
import { applyChange } from '../lib/settings/changes.js';
import { choicesIn, SETTINGS_KEY } from '../lib/settings/settings.js';
import { Refusal } from './router.js';

/** @typedef {import('../lib/settings/settings.js').Settings} Settings */

/** @param {import('./app.js').App} app @returns {Record<string, import('./router.js').Handler>} */
export function createSettingsCommands(app) {
  let last = Promise.resolve(/** @type {unknown} */ (undefined));

  /** @param {import('../lib/settings/changes.js').Change} change */
  async function apply(change) {
    if (app.status.current.upgrade.state === 'failed') throw new Refusal(app.status.current.upgrade.error);
    const before = app.settings;
    const settings = applyChange(before, change);
    // The panel compares posts with a prompt as soon as it hears of it, so what the model reads comes first.
    // Without the model the prompt is saved all the same and read when the model works again.
    await app.prompts.read(settings).catch(() => {});
    await app.environment.browser.storage.local.set({ [SETTINGS_KEY]: choicesIn(settings) });
    app.useSettings(settings);
    app.tell({ type: MESSAGE.CHANGED, settings: true });

    /** @param {(settings: Settings) => unknown} part */
    const differs = (part) => JSON.stringify(part(before)) !== JSON.stringify(part(settings));
    const hasOtherPrompts = differs(({ prompts }) => prompts.map(({ text, enabled, collects }) => [text, enabled, collects]));
    const matchesOthers = hasOtherPrompts || differs(({ strictness, rememberSkipped }) => [strictness, rememberSkipped]);
    const offerAgain = matchesOthers || differs(({ ignored, collectAds }) => [ignored, collectAds]);
    if (offerAgain || differs(({ hasStarted, paused, sites, everySite }) => [hasStarted, paused, sites, everySite])) app.inBackground(app.pages.settingsChanged({ offerAgain }));
    // Tidying collects for good what matches now. Somebody who only tries out another strictness does not want that.
    if (hasOtherPrompts) app.inBackground(app.tidy.afterChange().then(() => app.opinions.resume()));
    else if (matchesOthers) app.inBackground(app.opinions.resume());
    if (before.rememberSkipped && !settings.rememberSkipped) app.inBackground(app.tidy.forgetSkipped());
    else if (matchesOthers && !settings.rememberSkipped) app.inBackground(app.tidy.forgetLater());
    if (differs(({ secondOpinion }) => secondOpinion)) app.inBackground(app.opinions.settingsChanged());
    return { settings };
  }

  return {
    [MESSAGE.CHANGE_SETTINGS]({ change }) {
      const work = last.then(() => apply(change));
      last = work.catch(() => {});
      return work;
    },
    async [MESSAGE.READ_PROMPT]({ text }) {
      app.model.tryAgain();
      const { vector, ...facts } = await app.model.readPrompt(String(text ?? '').slice(0, 1000));
      return { vector: [...vector], ...facts };
    }
  };
}
