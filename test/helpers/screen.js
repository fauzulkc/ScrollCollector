/**
 * A window for unit tests. Nothing is laid out there, so a test says where the parts of a page lie, and the stand-in for
 * IntersectionObserver reports what a browser would: every part once when it is observed, and again whenever the visible
 * share of it reaches or leaves one of the thresholds that were asked for.
 */
import { vi } from 'vitest';

/** @typedef {{ left: number, top: number, width: number, height: number }} Box */

/** @param {{ width?: number, height?: number }} [size] */
export function openWindow({ width = 1000, height = 800 } = {}) {
  /** Where things lie on the page. Everything else has no place, as if it were not shown. @type {Map<Element, Box>} */
  const places = new Map();
  /** @type {Set<StandIn>} */
  const observers = new Set();
  let [scrolledTo, scrolledRight] = [0, 0];

  class StandIn {
    /** @param {IntersectionObserverCallback} callback @param {IntersectionObserverInit} [options] */
    constructor(callback, { threshold = 0 } = {}) {
      this.callback = callback;
      this.thresholds = [threshold].flat().sort((one, other) => one - other);
      /** What was said last about each part. @type {Map<Element, string>} */
      this.observed = new Map();
      observers.add(this);
    }

    /** @param {Element} element */
    observe(element) {
      if (this.observed.has(element)) return;
      this.observed.set(element, '');
      setTimeout(() => this.report());
    }

    /** @param {Element} element */
    unobserve(element) {
      this.observed.delete(element);
    }

    disconnect() {
      this.observed.clear();
    }

    report() {
      const entries = [...this.observed].flatMap(([target, before]) => {
        const entry = entryOf(target);
        const now = `${entry.isIntersecting} ${this.thresholds.filter((threshold) => threshold <= entry.intersectionRatio).length}`;
        this.observed.set(target, now);
        return now === before ? [] : [entry];
      });
      if (entries.length) this.callback(entries, this);
    }
  }

  /** @param {Element} target */
  function entryOf(target) {
    const { left, top, width, height } = (target.isConnected && places.get(target)) || { left: 0, top: -1e6, width: 0, height: 0 };
    const seenWidth = Math.min(left - scrolledRight + width, innerWidth) - Math.max(left - scrolledRight, 0);
    const seenHeight = Math.min(top - scrolledTo + height, innerHeight) - Math.max(top - scrolledTo, 0);
    const isIntersecting = seenWidth >= 0 && seenHeight >= 0;
    const seen = isIntersecting ? { width: seenWidth, height: seenHeight } : { width: 0, height: 0 };
    const share = width * height ? (seen.width * seen.height) / (width * height) : Number(isIntersecting);
    return { target, isIntersecting, intersectionRatio: share, intersectionRect: seen, boundingClientRect: { width, height } };
  }

  const report = () => observers.forEach((observer) => observer.report());
  vi.stubGlobal('IntersectionObserver', StandIn);
  vi.stubGlobal('innerWidth', width);
  vi.stubGlobal('innerHeight', height);

  return {
    /** @param {Element} element @param {Partial<Box>} box */
    place(element, box) {
      places.set(element, { left: 0, top: 0, width: 600, height: 100, ...box });
      report();
    },
    /** @param {number} top @param {number} [left] */
    scrollTo(top, left = 0) {
      [scrolledTo, scrolledRight] = [top, left];
      report();
    }
  };
}
