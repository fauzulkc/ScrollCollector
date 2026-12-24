/**
 * What the page reader knows about a site. Everything that differs between sites is in one of these objects;
 * everything else (when a post is read, how text is taken out of a page, what is sent) is the same for all.
 */

/**
 * @typedef {object} PageSite
 * @property {string[]} hosts      hosts it covers, with their subdomains; [] = every other site
 * @property {string} posts        selector of the element that is one whole post, '' when no selector can describe it
 * @property {(part: Element) => Iterable<Element>} [find]
 *   finds the posts then: those a new part of the page contains or belongs to
 * @property {(post: Element, page: Location) => PostParts|null} read
 *   takes one post apart; null = this is not a post, or it cannot be told what is whose
 * @property {(root: Document) => boolean} [looksFull]
 *   the page shows posts to a person: if none can be read although this is true, the site has changed its pages
 */

/**
 * @typedef {object} PostParts
 * @property {string} key          lib/identity.js
 * @property {string} url          its own address, '' when the page does not give one
 * @property {string} author       the name as the site writes it, '' when unknown
 * @property {string} authorUrl    '' when unknown
 * @property {string} text         what the author wrote (content/text.js), nothing else
 * @property {boolean} ad          the site marks it as promoted
 * @property {string} image        address of the picture or video still of the post, '' when it has none
 */

export {};
