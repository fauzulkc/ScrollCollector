import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { BUDGETS } from '../scripts/perf/budgets.mjs';

it('the times that are measured are those docs/ARCHITECTURE.md promises', async () => {
  const [, budgets] = (await readFile('docs/ARCHITECTURE.md', 'utf8')).split(/^## \d+\. /m).slice(1, 3);
  const promised = [...budgets.matchAll(/at most ([\d.]+) (ms|s)\b/g)].map(([, number, unit]) => Number(number) * (unit === 's' ? 1000 : 1));
  const inOrder = (/** @type {number[]} */ times) => times.toSorted((one, other) => one - other);
  expect(inOrder(promised)).toEqual(inOrder(Object.values(BUDGETS)));
});
