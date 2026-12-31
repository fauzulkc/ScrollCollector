/**
 * Pages that are not for everybody: messages and mail, somebody's own account, what is not published yet, and forms to
 * write in. A site that somebody has added may hold all of them beside its public posts, and few say so themselves. So
 * a page is judged by its address, by its title, and by the folders of a mailbox. In doubt it is private: a post that is
 * missed costs less than a letter that is read.
 */
import { normalizeHost } from '../lib/sites.js';
import { isTyped } from './closed.js';

/** Parts of an address that lead to such pages. */
const PRIVATE_WORDS = 'edit|compose|submit|(?:post-)?preview|drafts|(?:direct-|private-)?messages|messaging|messenger|conversations|chats?|dms?|direct|inbox|outbox|(?:web)?mail|wp-admin|@me';
/** What the host and the path of such pages look like. */
const PRIVATE_PLACES = [
  // After "tag" and the like such a word is only a name.
  new RegExp(`(?<!/(?:[cgrtu]|tags?|tagged|topics?|labels?|categor(?:y|ies)|users?|wiki))/(?:${PRIVATE_WORDS})(?:/|$)`, 'i'),
  // Somebody's own things, at the beginning of a path. Tumblr calls its feed a dashboard.
  /^(?!tumblr\.com\/dashboard)[^/]+(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/(?:(?:my-?)?accounts?|settings|preferences|dashboard|checkout|cart|basket|(?:(?:my|your)-)?orders|billing|message)(?:\/|$)/i,
  // Previews of Ghost, and talks with an assistant.
  /\/[cp]\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}(?:\/|$)/i,
  // The scripts of old forums for messages and for new posts.
  /\/(?:ucp|usercp|private|privmsg|posting|newreply|newthread|newtopic|editpost)\.php$/i
];
/** ?preview=true, ?preview_id=12, and ?action=edit or ?folder=inbox. */
const PRIVATE_PARAMETER = new RegExp(`[?&;](?:(?:is_?)?(?:preview|draft)(?:[-_]?(?:id|key|nonce|token|secret))?=(?!(?:0|no|false)?(?:[&;]|$))|(?:_?action|act|do|folder|mode|page|section|tab|_?task|view)=(?:${PRIVATE_WORDS}|pm)(?:[&;]|$))`, 'i');
/** Hosts for nothing but mail and talks, also those with an assistant. */
const PRIVATE_HOST = /^(?:(?:web)?mail|outlook|messages|chat|teams|web\.(?:whatsapp|telegram))\.[^./]+\.|^(?:messenger\.com|chatgpt\.com|claude\.ai|gemini\.google\.com)\//;
/** What everybody can read there: the archive of a mailing list, and a talk that somebody has published. */
const PUBLISHED = /^[^/]+\/(?:archives|pipermail|hyperkitty|share)\//i;

/** What mail programs call their folders: for new letters, for sent ones, for unfinished, unwanted and deleted ones. */
const INBOX = 'inbox|posteingang|boîte de réception|bandeja de entrada|recibidos|caixa de entrada|posta in arrivo|postvak in|inkorg(?:en)?|indbakke|innboks|saapuneet|odebrane|doručená pošta|gelen kutusu|входящие|вхідні|受信トレイ|收件箱|收件匣|받은편지함';
const FOLDERS = [
  INBOX,
  'sent(?: (?:e?-?mail|items|messages))?|gesendete?(?: elemente| objekte)?|(?:messages |éléments )?envoyés|(?:elementos |itens )?enviados|(?:posta )?inviat[ai]|verzonden(?: items)?|skickat|sendte?(?: elementer)?|lähetetyt|wysłane|odeslaná pošta|gönderilen(?:ler)?|отправленные|надіслані|送信済み(?:トレイ)?|已发送(?:邮件)?|寄件備份|보낸편지함',
  'drafts?|entwürfe|brouillons|borradores|rascunhos|bozze|concepten|utkast|kladder|luonnokset|(?:wersje )?robocze|koncepty|taslaklar|черновики|чернетки|下書き|草稿箱?|임시보관함',
  'spam|junk(?: ?e?-?mail)?|(?:courrier )?indésirables?|correo no deseado|lixo eletrônico|posta indesiderata|ongewenste e-mail|skräppost|søppelpost|roskaposti|nevyžádaná pošta|спам|迷惑メール|垃圾邮件|垃圾郵件|스팸함',
  'trash|bin|deleted(?: (?:items|messages))?|papierkorb|gelöschte (?:elemente|objekte)|corbeille|papelera|lixeira|cestino|prullenbak|papperskorg(?:en)?|papirkurv|roskakori|kosz|koš|çöp(?: kutusu)?|корзина|кошик|ゴミ箱|已删除(?:邮件)?|垃圾桶|휴지통'
].map((names) => new RegExp(`^(?:${names})$`, 'i'));
const FOLDER = 'a, button, li, [role="treeitem"], [role="tab"], [role="option"], [role="link"], [role="button"]';
/** A menu that somebody has opened above any page. */
const MENU = '[role="menu"], [role="dialog"], dialog, details, [popover]';
/** "Inbox (3) - Pigeon Mail", or the mail address of its owner. In "Ada (@ada@pond.example)" there is none. */
const MAILBOX_TITLE = new RegExp(`^(?:\\(\\d+\\+?\\) )?(?:${INBOX})(?=\\s*(?:[(|:·•–—-]|$))|(?<![\\w@.+-])[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+`, 'i');
/** Who gets a letter that is being written; its subject stands in the field below. */
const RECIPIENTS = ':is(input, textarea):is([name="to" i], [name="cc" i], [name="bcc" i], [name="recipients" i])';

/** A message to a few people in Discourse, which has the same address as a public topic. */
const PRIVATE_PAGE = '.archetype-private_message';
/** What is not published in WordPress and in Drupal, and what is meant for one person in Mastodon, before and since version 5. */
const PRIVATE_CARD = ':is(article, [class*="type-"]):is(.status-draft, .status-auto-draft, .status-pending, .status-private, .status-future, .status-trash), .node--unpublished, .node-unpublished, [class*="status-direct"], [class*="wrapper-direct"], [class*="status__isMessage"]';

/** Folders stand above the letters, near the beginning of a page. */
const LABELS_SEARCHED = 300;
/** Milliseconds until a page without a mailbox is searched for one again. Every time it takes twice as long, up to the last. */
const SEARCH_WAITS = { first: 250, last: 8000 };
/** The page at an address. Its folders may come later than its letters, and may be folded away again. */
let known = { address: '', isPrivate: false, searchAt: 0, wait: 0 };

/** Whether an address leads to a page that is not for everybody. @param {string} address */
export function isPrivateAddress(address) {
  const place = placeOf(address);
  return (PRIVATE_HOST.test(place) && !PUBLISHED.test(place)) || PRIVATE_PARAMETER.test(new URL(address).search) || PRIVATE_PLACES.some((pattern) => pattern.test(place));
}

/** The host and the path of an address. Some sites keep a path of their own behind the #. @param {string} address */
function placeOf(address) {
  const { hostname, pathname, hash } = new URL(address);
  return normalizeHost(hostname) + pathname + (/^#!?(\/.*)/.exec(hash)?.[1] ?? '');
}

/** Whether the page that is open is not for everybody. */
export function isPrivatePage() {
  const address = location.href;
  if (known.address !== address) known = { address, isPrivate: isPrivateAddress(address), searchAt: 0, wait: SEARCH_WAITS.first };
  if (!known.isPrivate && performance.now() >= known.searchAt) {
    known.isPrivate = !PUBLISHED.test(placeOf(address)) && isMailbox();
    known.searchAt = performance.now() + known.wait;
    known.wait = Math.min(known.wait * 2, SEARCH_WAITS.last);
  }
  return known.isPrivate || document.body.matches(PRIVATE_PAGE);
}

/** Whether a post, or something in it, is marked as meant for a few people. @param {Element} post @param {(part: Element) => boolean} isOwn   whether a part of it belongs to this post and to no other */
export function isPrivateCard(post, isOwn) {
  return post.closest(PRIVATE_CARD) !== null || Array.from(post.querySelectorAll(PRIVATE_CARD)).some(isOwn);
}

/** Whether a page shows somebody's mail. A forum names one folder above its pages, a mail program shows several. */
function isMailbox() {
  const isLetter = document.querySelector('[name="subject" i]') !== null && document.querySelector(RECIPIENTS)?.checkVisibility();
  if (isLetter || MAILBOX_TITLE.test(document.title)) return true;
  const found = new Set();
  for (const label of Array.from(document.querySelectorAll(FOLDER)).slice(0, LABELS_SEARCHED)) {
    if (isTyped(label)) continue;
    // Beside the name stands how many letters are new.
    const name = label.textContent.replace(/[\d\s()[\],.]+/g, ' ').trim();
    const folder = name.length < 30 ? FOLDERS.findIndex((names) => names.test(name)) : -1;
    if (folder >= 0 && label.checkVisibility() && !label.closest(MENU) && found.add(folder).size > 1) return true;
  }
  return false;
}
