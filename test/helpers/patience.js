/**
 * What a test waits for comes within milliseconds. On a computer that is slow or busy with other things it may take
 * longer than the second Vitest allows, and that is not what a test is about.
 */
import { vi } from 'vitest';

const { waitFor } = vi;
vi.waitFor = (callback, options) => waitFor(callback, { timeout: 15_000, .../** @type {object} */ (options) });
