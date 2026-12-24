/** Small preview pictures of posts. (Interface; the implementation follows.) */
/** @param {import('./app.js').App} app */
export function createPreviews(app) {
  return {
    /** Fetches, shrinks and stores the picture of a post, later and one at a time. @param {number} row @param {string} image */
    add(row, image) { void row; void image; void app; }
  };
}
