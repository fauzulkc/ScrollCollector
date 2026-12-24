/**
 * The keys a person enters for a cloud service. They live under their own name in chrome.storage.local, which the
 * worker closes to web pages. They are never exported, logged or put into a message: the panel only learns whether
 * a key is set and how it ends.
 */

const SECRETS_KEY = 'secrets';
const PROVIDERS = /** @type {const} */ (['openai', 'jev']);
const LONGEST = 512;

/** @typedef {'openai'|'jev'} Provider */
/** @typedef {Record<Provider, { set: boolean, ending: string }>} Keys   `ending`: the last four characters of a long key */

/** @param {chrome.storage.StorageArea} storage @returns {Promise<Partial<Record<Provider, string>>>} */
async function readAll(storage) {
  const stored = /** @type {any} */ ((await storage.get(SECRETS_KEY))[SECRETS_KEY]);
  return Object.fromEntries(PROVIDERS.filter((provider) => stored?.[provider] && typeof stored[provider] === 'string').map((provider) => [provider, stored[provider]]));
}

/** @param {chrome.storage.StorageArea} storage @param {Provider} provider @returns {Promise<string>} '' when none is set */
export async function readKey(storage, provider) {
  return (await readAll(storage))[provider] || '';
}

/** @param {chrome.storage.StorageArea} storage @returns {Promise<Keys>} */
export async function describeKeys(storage) {
  const all = await readAll(storage);
  return /** @type {Keys} */ (Object.fromEntries(PROVIDERS.map((provider) => {
    const key = all[provider] || '';
    return [provider, { set: key !== '', ending: key.length >= 12 ? key.slice(-4) : '' }];
  })));
}

/** The keys are stored together, so they are written one after the other. */
let last = Promise.resolve();

/**
 * @param {chrome.storage.StorageArea} storage
 * @param {Provider} provider
 * @param {string} value   '' removes the key
 */
export async function writeKey(storage, provider, value) {
  if (!PROVIDERS.includes(provider)) throw new Error('Unknown service.');
  const key = String(value ?? '').trim();
  if (key.length > LONGEST || /\s/.test(key)) throw new Error('This does not look like a key.');
  const work = last.then(async () => {
    const all = await readAll(storage);
    if (key) all[provider] = key;
    else delete all[provider];
    await storage.set({ [SECRETS_KEY]: all });
  });
  last = work.catch(() => {});
  await work;
}

/** Takes everything that looks like a key out of an error text. @param {unknown} text @param {string} [key] */
export function withoutKeys(text, key = '') {
  let clean = String(text ?? '');
  if (key.length >= 6) clean = clean.split(key).join('[key]');
  return clean
    .replace(/\bBearer\s+[^\s"',;]+/gi, 'Bearer [key]')
    .replace(/\bsk-[\w-]{8,}/g, '[key]')
    .replace(/(\bapi[-_]key["']?\s*[:=]\s*["']?)[^\s"',;&]+/gi, '$1[key]');
}
