/** What the exported files have in common. Pure. */

/**
 * A post with what the panel says about it.
 * @typedef {object} Entry
 * @property {import('../../panel/view.js').PanelPost} post
 * @property {ReturnType<typeof import('../../panel/view.js').matchesOf>} matches   its matches and possible matches
 * @property {string|null} topic   id of the topic the panel shows
 * @property {string} place        where the panel lists it: PLACE, or 'ignored'
 */

/** Takes out what is left of an emoji where a text was cut: no text file can hold half a character. @param {string} text */
export const wholeCharacters = (text) => text.replace(/\p{Surrogate}/gu, '');

/** Swedes write a time the way every spreadsheet understands it: 2026-12-24 14:32. */
const LOCAL_TIME = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short' });
/** @param {number} at */
export const localTime = (at) => LOCAL_TIME.format(at);

/** "scrollcollector-2026-12-24-1432-12-posts.json" @param {string} extension @param {number} posts @param {number} at */
export const fileName = (extension, posts, at) => `scrollcollector-${localTime(at).replace(' ', '-').replace(':', '')}-${posts}-${posts === 1 ? 'post' : 'posts'}.${extension}`;
