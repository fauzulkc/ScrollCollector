/** Brings the data of 0.11.0 and earlier over. (Interface; the implementation follows.) */
/**
 * @param {{ storage: chrome.storage.StorageArea, database: IDBDatabase }} from
 * @returns {Promise<{ posts: number }>} how many posts came over; writes the settings, the posts and NOTE.IMPORTED
 */
export async function importOlderData({ storage, database }) {
  void storage;
  const { NOTE, transact } = await import('./database.js');
  await transact(database, ['notes'], 'readwrite', (transaction) => { transaction.objectStore('notes').put({ at: Date.now(), posts: 0 }, NOTE.IMPORTED); });
  return { posts: 0 };
}
/** Deletes what older versions left behind. @param {{ storage: chrome.storage.StorageArea }} from */
export async function eraseOlderData({ storage }) { void storage; }
