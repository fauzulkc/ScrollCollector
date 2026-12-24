/** How numbers, times, names and colours are written, everywhere in the panel and in exported files. */
import { DEFAULT_SITES } from '../lib/sites.js';
import { hashText } from '../lib/text.js';

const NUMBER = new Intl.NumberFormat('en');
const DAY = 24 * 60 * 60 * 1000;

/** @param {number} value */
export const count = (value) => NUMBER.format(value);

/** "1 post", "1,204 posts". @param {number} value @param {string} noun @param {string} [nouns] */
export const counted = (value, noun, nouns = `${noun}s`) => `${count(value)} ${value === 1 ? noun : nouns}`;

/** Midnight before a moment, in the person's time zone. @param {number} at */
export const startOfDay = (at) => new Date(at).setHours(0, 0, 0, 0);

/** How many calendar days ago. @param {number} at @param {number} now */
const daysAgo = (at, now) => Math.round((startOfDay(now) - startOfDay(at)) / DAY);

/**
 * Writes dates, with the year only when it is not this one. Making a formatter is slow, so each is made once.
 * @param {Intl.DateTimeFormatOptions} options
 * @returns {(at: number, now: number) => string}
 */
function dateWriter(options) {
  const thisYear = new Intl.DateTimeFormat('en-GB', options);
  const otherYear = new Intl.DateTimeFormat('en-GB', { ...options, year: 'numeric' });
  return (at, now) => (new Date(at).getFullYear() === new Date(now).getFullYear() ? thisYear : otherYear).format(at);
}
const shortDate = dateWriter({ day: 'numeric', month: 'short' });
const longDate = dateWriter({ weekday: 'long', day: 'numeric', month: 'long' });
const MOMENT = new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeStyle: 'short' });

/** The time on a card: "now", "5 min", "3 h", "yesterday", "12 Oct". @param {number} at @param {number} [now] */
export function timeAgo(at, now = Date.now()) {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes} min`;
  const days = daysAgo(at, now);
  if (days < 1) return `${Math.floor(minutes / 60)} h`;
  return days === 1 ? 'yesterday' : shortDate(at, now);
}

/** The heading over the posts of one day. @param {number} at @param {number} [now] */
export function dayOf(at, now = Date.now()) {
  const days = daysAgo(at, now);
  if (days < 1) return 'Today';
  return days === 1 ? 'Yesterday' : longDate(at, now);
}

/** Day and time in full: "Thursday 24 December 2026 at 14:05". @param {number} at */
export const fullDate = (at) => MOMENT.format(at);

/** "Storms", "Storms and Visas", "Storms, Visas and Health". @param {string[]} names */
export const listed = (names) => (names.length < 2 ? names.join() : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** A prompt is called by its name, or by its own words. @param {{ name: string, text: string }} prompt */
export const promptName = ({ name, text }) => name || text.replace(/\s+/g, ' ');

/** @param {string} host */
export const siteName = (host) => DEFAULT_SITES.find((site) => site.host === host)?.name ?? host;

/** Numbers that follow each other get hues that are far apart. @param {number} number */
const hueOf = (number) => Math.round(265 + number * 137.5) % 360;

/** The ground of a site's mark: always the same for one host, and dark enough for a white letter. @param {string} host */
export function siteColour(host) {
  const place = DEFAULT_SITES.findIndex((site) => site.host === host);
  return `oklch(0.5 0.12 ${place < 0 ? parseInt(hashText(host), 36) % 360 : hueOf(place)})`;
}

/** The dot of a prompt, which can be seen on light and on dark cards. @param {number} colour   the number the prompt keeps (lib/settings/settings.js) */
export const promptColour = (colour) => `oklch(0.61 0.17 ${hueOf(colour)})`;
