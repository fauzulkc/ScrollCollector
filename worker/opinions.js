/** Second opinions about possible matches. (Interface; the implementation follows.) */
/** @param {import('./app.js').App} app */
export function createOpinions(app) {
  return {
    /** Posts that were just stored: the only ones a cloud service may be asked about. @param {number[]} rows */
    consider(rows) { void rows; void app; },
    /** Continues with everything that is still open for the browser's own model. */
    async resume() {},
    /** The person chose another provider. */
    async settingsChanged() {},
    /** Reads the state of the providers again and puts it into app.status. */
    async refresh() {},
    /** @type {Record<string, import('./router.js').Handler>} SET_KEY, TEST_PROVIDER, BROWSER_MODEL_CHANGED */
    handlers: {}
  };
}
