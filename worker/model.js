/** The bundled model in the worker: loaded when the first text needs it, gone from memory when Chrome stops the worker. */
/** @typedef {import('../lib/engine/engine.js').Reading} Reading */

/** Lets other events in between two texts, so that a click in the panel never waits for a batch of posts. */
const turn = () => new Promise((resolve) => {
  const { scheduler } = /** @type {any} */ (globalThis);
  if (scheduler?.postTask) scheduler.postTask(resolve);
  else setTimeout(resolve);
});

/** @param {import('./app.js').App} app */
export function createModel(app) {
  /** @type {Promise<import('../lib/engine/engine.js').Engine>|undefined} */
  let loading;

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
    /** @param {string} text @returns {Promise<Reading>} */
    async readPost(text) {
      const { readPost } = await engine();
      await turn();
      return readPost(text);
    },
    /** @param {string} text @returns {Promise<Reading>} */
    async readPrompt(text) {
      const { readPrompt } = await engine();
      await turn();
      return readPrompt(text);
    }
  };
}
