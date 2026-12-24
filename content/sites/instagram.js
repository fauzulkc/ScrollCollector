/** Instagram. The author of a post is an account; what they wrote stands after the name of that account, below the picture. */
import { identityOfText, identityOfUrl } from '../../lib/identity.js';
import { textOf } from '../text.js';
import { countPosts, isBelow, pictureAt } from './parts.js';

/** Pictures of accounts are in folders of their own, which end in -19. */
const PICTURE = 'img[src*="/v/t"]:not([src*="-19/"]), video[poster]';
/** The line that says who likes a post. In some languages it begins with a name, as the caption does. */
const LIKES = 'a[href*="/liked_by/"]';
/**
 * Instagram marks an ad in no other way than with a word, where other posts have their age. In 2026 it is trying out
 * "Ad" in place of "Sponsored".
 */
const AD = new Set(['Ad', 'Anzeige', 'Publicité', 'Annonce', 'Anuncio', 'Anúncio', 'Annuncio', 'Inserzione', 'Advertentie', 'Annons', 'Annonse', 'Mainos',
  'Reklama', 'Reklam', 'Iklan', 'Quảng cáo', 'โฆษณา', 'विज्ञापन', 'বিজ্ঞাপন', 'إعلان', 'מודעה', '广告', '廣告', 'Sponsored', 'Gesponsert', 'Sponsorisé', 'Sponsorisée', 'Publicidad', 'Patrocinado', 'Sponsorizzato', 'Gesponsord', 'Sponsrad',
  'Sponsrat', 'Sponset', 'Sponsoreret', 'Sponsoroitu', 'Sponsorowane', 'Sponzorováno', 'Sponzorované', 'Hirdetés', 'Sponsorizat', 'Χορηγούμενη',
  'Реклама', 'Sponsorlu', 'Bersponsor', 'Disponsori', 'Được tài trợ', 'ได้รับการสนับสนุน', 'प्रायोजित', 'স্পনসর্ড', 'ممول', 'ממומן', '広告', '광고', '贊助']);

/** @type {import('../site.js').PageSite} */
export const instagram = {
  hosts: ['instagram.com'],
  posts: 'article',

  read(post) {
    const links = /** @type {HTMLAnchorElement[]} */ (Array.from(post.querySelectorAll('a[href]')));
    const names = links.filter(isAccountName);
    const text = captionOf(post, names);
    if (!text) return null;
    const author = textOf(names[0]);
    return {
      ...links.map((link) => identityOfUrl(link.href)).find(Boolean) ?? identityOfText(text, author),
      author,
      authorUrl: author && `https://www.instagram.com/${author}/`,
      text,
      ad: isAd(post, names),
      image: pictureAt(post.querySelector(PICTURE))
    };
  },

  looksFull: (root) => countPosts(root, 'main a:is([href*="/p/"], [href*="/reel/"]):has(time)') >= 3
};

/** @param {HTMLAnchorElement} link */
function isAccountName(link) {
  return new URL(link.href).pathname.replace(/\/$/, '') === `/${textOf(link)}`;
}

/** The mark of an ad is above the caption, which begins with the author's name once more. @param {Element} post @param {Element[]} names */
function isAd(post, names) {
  const caption = names.slice(1).find((name) => textOf(name) === textOf(names[0]));
  return Array.from(post.querySelectorAll('span')).some((label) => AD.has(label.textContent.trim()) && !(caption && isBelow(label, caption)));
}

/**
 * The first name in a post is the one at its top. The caption begins with the same name once more, as a comment
 * begins with the name of the person who wrote it. The page of one post shows the caption as its heading.
 * @param {Element} post
 * @param {Element[]} names
 */
function captionOf(post, names) {
  const heading = post.querySelector('h1');
  if (heading) return textOf(heading);
  const author = textOf(names[0]);
  for (const name of names.slice(1).filter((other) => textOf(other) === author)) {
    let line = name;
    while (line !== post && line.parentElement && textOf(line) === author) line = line.parentElement;
    const text = textOf(line);
    if (text.startsWith(author) && !line.querySelector(LIKES) && !isComment(line)) return text.slice(author.length).trim();
  }
  return '';
}

/** A comment has its age and a heart of its own. Next to a caption are the heart, the arrow and the flag of the post. @param {Element} line */
function isComment(line) {
  const pictures = 'button svg, [role="button"] svg';
  /** @type {Element|null} */
  let row = line;
  while (row && !row.querySelector(pictures)) row = row.parentElement;
  return Boolean(line.querySelector('time')) || row?.querySelectorAll(pictures).length === 1;
}
