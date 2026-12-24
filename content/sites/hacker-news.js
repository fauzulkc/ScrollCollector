/** Hacker News. A story is a title; what its author wrote stands on its own page. A comment is a post of its own. */
import { identityOfUrl } from '../../lib/identity.js';
import { textOf } from '../text.js';

const AUTHOR = 'a[href^="user?id="]';

/** @type {import('../site.js').PageSite} */
export const hackerNews = {
  hosts: ['news.ycombinator.com'],
  posts: 'tr.athing',

  read(post) {
    const comment = post.querySelector('.commtext');
    const text = comment ? textOf(comment) : textOfStory(post);
    const identity = identityOfUrl(`https://news.ycombinator.com/item?id=${post.id}`);
    if (!identity || !text) return null;
    // The row below a title says who posted it. A job offer has no author.
    const author = /** @type {HTMLAnchorElement|null|undefined} */ ((comment ? post : post.nextElementSibling)?.querySelector(AUTHOR));
    return { ...identity, author: textOf(author), authorUrl: author?.href ?? '', text, ad: false, image: '' };
  },

  looksFull: (root) => root.querySelectorAll('a[href^="item?id="]').length >= 10
};

/** @param {Element} story */
function textOfStory(story) {
  const title = textOf(story.querySelector('.titleline'), { without: '.sitebit' });
  const words = textOf(story.closest('.fatitem')?.querySelector('.toptext'));
  return [title, words].filter(Boolean).join('\n\n');
}
