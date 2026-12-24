/**
 * Small preview pictures of posts. A picture is fetched once, soon after its post was stored, one after the other.
 * Its address is only kept in memory until then; a post whose picture cannot be had simply has none.
 */
import { readPosts, readPreview } from '../lib/collection/database.js';
import { MESSAGE } from '../lib/messages.js';
import { fetchPicture } from '../lib/previews/fetch.js';
import { shrink } from '../lib/previews/shrink.js';
import { DEFAULT_SITES } from '../lib/sites.js';

/** Most pictures that wait. When more are added, the ones that have waited longest are given up. */
const MAXIMUM_WAITING = 100;

/** @param {import('./app.js').App} app */
export function createPreviews(app) {
  /** Addresses by row. @type {Map<number, string>} */
  const waiting = new Map();
  let isWorking = false;

  async function work() {
    isWorking = true;
    // The loop also sees what is added while it runs.
    for (const [row, image] of waiting) {
      waiting.delete(row);
      await store(row, image).catch(() => {});
    }
    isWorking = false;
  }

  /** @param {number} row @param {string} image */
  async function store(row, image) {
    const [post] = await readPosts(app.database, [row]);
    const site = DEFAULT_SITES.find(({ host }) => host === post?.site);
    if (!site || (await readPreview(app.database, row))) return;
    // Without Chrome's permission the picture server would be told which extension asks, and nothing would come back.
    if (!(await app.environment.browser.permissions.contains({ origins: [...site.images] }))) return;
    const preview = await shrink(await fetchPicture(image, site.images, app.environment.fetch));
    if (await app.collection.setPreview(row, preview)) app.tell({ type: MESSAGE.CHANGED, rows: [row] });
  }

  return {
    /** Fetches, shrinks and stores the picture of a post, later and one at a time. @param {number} row @param {string} image */
    add(row, image) {
      // Pictures are new for people who come from 0.11.0: they read about it first (panel/WhatChanged.jsx).
      if (app.settings.hasNews) return;
      waiting.set(row, image);
      const [oldest] = waiting.keys();
      if (waiting.size > MAXIMUM_WAITING) waiting.delete(oldest);
      if (!isWorking) app.inBackground(app.keepAwake(work));
    }
  };
}
