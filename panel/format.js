/** How numbers, times and names are written, everywhere in the panel and in exported files. */
import { DEFAULT_SITES } from '../lib/sites.js';

const NUMBER = new Intl.NumberFormat('en');
const DAY = 24 * 60 * 60 * 1000;

/** @param {number} value */
export const count = (value) => NUMBER.format(value);

/** "1 post", "1,204 posts". @param {number} value @param {string} noun @param {string} [nouns] */
export const counted = (value, noun, nouns = `${noun}s`) => `${count(value)} ${value === 1 ? noun : nouns}`;

/** Midnight before a moment, in the person's time zone. @param {number} at */
const startOfDay = (at) => new Date(at).setHours(0, 0, 0, 0);

/** How many calendar days ago. @param {number} at @param {number} now */
const daysAgo = (at, now) => Math.round((startOfDay(now) - startOfDay(at)) / DAY);

/** @param {number} at @param {number} now @param {Intl.DateTimeFormatOptions} options */
const date = (at, now, options) => new Date(at).toLocaleDateString('en-GB', { ...options, ...(new Date(at).getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) });

/** The time on a card: "now", "5 min", "3 h", "yesterday", "12 Oct". @param {number} at @param {number} [now] */
export function timeAgo(at, now = Date.now()) {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes} min`;
  const days = daysAgo(at, now);
  if (days < 1) return `${Math.floor(minutes / 60)} h`;
  return days === 1 ? 'yesterday' : date(at, now, { day: 'numeric', month: 'short' });
}

/** The heading over the posts of one day. @param {number} at @param {number} [now] */
export function dayOf(at, now = Date.now()) {
  const days = daysAgo(at, now);
  if (days < 1) return 'Today';
  return days === 1 ? 'Yesterday' : date(at, now, { weekday: 'long', day: 'numeric', month: 'long' });
}

/** A prompt is called by its name, or by its own words. @param {{ name: string, text: string }} prompt */
export const promptName = ({ name, text }) => name || text.replace(/\s+/g, ' ');

/** @param {string} host */
export const siteName = (host) => DEFAULT_SITES.find((site) => site.host === host)?.name ?? host;
