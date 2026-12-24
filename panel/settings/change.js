/**
 * Changes a setting and waits until the panel shows the result, so that what is said about it next is true.
 * @param {import('../store.js').Store} store
 * @param {import('../../lib/settings/changes.js').Change} change
 * @returns {Promise<{ ok: true, settings: import('../../lib/settings/settings.js').Settings } | { ok: false, error: string }>}
 */
export async function changeAndShow(store, change) {
  const answer = await store.change(change);
  await store.last;
  return answer;
}
