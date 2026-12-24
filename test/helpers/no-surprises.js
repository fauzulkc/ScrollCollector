/**
 * The worker and the panel write what should not have happened to the console, and go on. A test that brings it about on
 * purpose replaces console.error itself; anywhere else it is a fault that no expectation may have noticed.
 */
import { afterEach } from 'vitest';

/** @type {any[][]} */
const written = [];
const { error: write } = console;
console.error = (...words) => {
  written.push(words);
  write(...words);
};

afterEach(() => {
  const surprises = written.splice(0).map((words) => words.map((word) => word?.stack ?? String(word)).join(' '));
  if (surprises.length) throw new Error(`Written to the console without a test expecting it:\n${surprises.join('\n')}`);
});
