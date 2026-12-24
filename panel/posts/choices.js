/** What a person can narrow a list with. The prompt is not one of them: it opens a list of its own. */

/** @typedef {import('../view.js').Choices} Choices */

/** @type {Readonly<Pick<Choices, 'topic'|'site'|'author'|'favourites'|'words'>>} */
export const NO_FILTERS = Object.freeze({ topic: null, site: null, author: null, favourites: false, words: '' });

/** @param {Choices} choices */
export const hasFilters = ({ topic, site, author, favourites, words }) => topic !== null || site !== null || author !== null || favourites || words.trim() !== '';
