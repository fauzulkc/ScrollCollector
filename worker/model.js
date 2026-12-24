/** The bundled model in the worker: loaded when the first text needs it, gone from memory when Chrome stops the worker. */
/** @typedef {import('../lib/engine/engine.js').Reading} Reading */

/** Milliseconds for which posts wait at most until a command of the panel is done: a test of a cloud service takes much longer. */
const LONGEST_COMMAND = 1000;

/** Lets everything else that waits go before the next text. @param {'user-visible'|'background'} priority */
const turn = (priority) => new Promise((resolve) => {
  const { scheduler } = /** @type {any} */ (globalThis);
  if (scheduler?.postTask) scheduler.postTask(resolve, { priority });
  else setTimeout(resolve);
});

/** @param {import('./app.js').App} app */
export function createModel(app) {
  /** @type {Promise<import('../lib/engine/engine.js').Engine>|undefined} */
  let loading;
  /** Commands of the panel that are under way. @type {Set<Promise<void>>} */
  const commands = new Set();

  function engine() {
    if (!loading) {
      app.status.set({ model: { state: 'loading', error: '' } });
      loading = app.environment.loadEngine(app.environment.openFile).then(
        (loaded) => {
          app.status.set({ model: { state: 'ready', error: '' } });
          return loaded;
        },
        (error) => {
          loading = undefined; // the next text tries again
          app.status.set({ model: { state: 'failed', error: `The model could not be started: ${error instanceof Error ? error.message : error}` } });
          throw error;
        }
      );
    }
    return loading;
  }

  return {
    /**
     * What somebody clicks is done before the next post is read. A command waits for the database several times, and
     * each time every batch of posts would otherwise read one more: seconds, when somebody scrolls fast.
     * @param {Promise<unknown>} command
     */
    giveWayTo(command) {
      const passing = Promise.race([command, app.environment.pause(LONGEST_COMMAND)]).then(() => {}, () => {}).finally(() => commands.delete(passing));
      commands.add(passing);
    },
    /** @param {string} text @returns {Promise<Reading>} */
    async readPost(text) {
      const { readPost } = await engine();
      do {
        await Promise.all(commands);
        await turn('background');
      } while (commands.size);
      return readPost(text);
    },
    /** @param {string} text @returns {Promise<Reading>} */
    async readPrompt(text) {
      const { readPrompt } = await engine();
      await turn('user-visible');
      return readPrompt(text);
    }
  };
}
