/** The collection on the disk: a post is stored once, completed when more of it is seen, and stays away once it is removed. */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Collection, hasGrown, MAXIMUM_REMOVED, newPost } from '../lib/collection/collection.js';
import { answerOf, NOTE, openDatabase, readAllPosts, readNote, readPosts, readPreview, transact } from '../lib/collection/database.js';
import { contentKeyOf } from '../lib/identity.js';
import { MAXIMUM_TEXT } from '../lib/text.js';

const LONG = 'We are hiring two bakers for our new shop near the station. Early shifts, paid training.';
const VECTOR = new Int8Array(384).fill(1);

/** @param {object} [fields] @returns {any} a post as the worker stores it */
function post(fields = {}) {
  const whole = { key: 'x:1', site: 'x.com', url: '', author: 'Ada', authorUrl: '', text: 'robots', at: 1, ad: false, collected: true, favourite: false, kept: false, topic: null, vector: VECTOR, familiar: true, answers: {}, ...fields };
  return { ...whole, contentKey: contentKeyOf(whole.text, whole.author) };
}
/** @type {import('../lib/collection/database.js').Database} */
let database;
/** @type {Collection} */
let collection;
beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  database = await openDatabase();
  collection = new Collection(database);
});
const all = () => readAllPosts(database);
const keys = async () => (await all()).map(({ key }) => key);
const looked = async (/** @type {any} */ seen) => (await collection.look([seen]))[0];

describe('a post as a page gives it', () => {
  it('has its words exactly as they are written', () => {
    const text = '𝗪𝗲 𝗮𝗿𝗲 𝗵𝗶𝗿𝗶𝗻𝗴 🥐\n\nＴｗｏ bakers:  early shifts\n• paid training';
    expect(newPost({ key: 'x:1', text: `\n${text} ` }, 'x.com')).toMatchObject({ text });
  });

  it('keeps the part of its address that leads to one reply of the page', () => {
    const seen = { key: 'u:https://example.com/t/5?page=2#post-7', url: 'https://example.com/t/5/?page=2&utm_source=feed#post-7', text: 'robots' };
    expect(newPost(seen, 'example.com')).toMatchObject({ key: seen.key, url: 'https://example.com/t/5?page=2#post-7' });
  });

  it('is cut where the page gives far too much', () => {
    const endless = 'x'.repeat(100_000);
    const address = `https://example.com/${endless}`;
    const { text, author, url, authorUrl } = /** @type {any} */ (newPost({ key: 'x:1', text: endless, author: endless, url: address, authorUrl: address }, 'x.com'));
    expect([text.length, author.length, url, authorUrl]).toEqual([MAXIMUM_TEXT, 200, '', '']);
    expect(newPost({ key: `u:${address}`, text: 'robots' }, 'example.com')).toBe(null);
  });
});

describe('saving', () => {
  it('stores new posts in order and gives their rows', async () => {
    expect(await collection.save([post(), post({ key: 'x:2', text: 'gardens' })])).toEqual([1, 2]);
    expect(await all()).toEqual([{ ...post(), row: 1 }, { ...post({ key: 'x:2', text: 'gardens' }), row: 2 }]);
    expect(await readPosts(database, [2, 99])).toMatchObject([{ key: 'x:2' }]);
    expect(await collection.count()).toBe(2);
  });

  it('stores two sightings of one post in the same batch once, with everything both show', async () => {
    expect(await collection.save([post({ author: '' }), post({ text: LONG }), post({ key: 'x:2' })])).toEqual([1, 1, 2]);
    expect(await all()).toMatchObject([{ text: LONG, author: 'Ada' }, { key: 'x:2' }]);
  });

  it('stores a batch as if its posts had come one after the other', async () => {
    const names = ['t:abc', 't:abd', 'li:urn:li:activity:7', 'li:urn:li:share:8', 'li:urn:li:activity:9', 'x:1', 'x:2'];
    let seed = 7;
    const one = (/** @type {any[]} */ list) => list[(seed = (seed * 48271) % 2147483647) % list.length];
    for (let round = 0; round < 60; round++) {
      const batches = Array.from({ length: 3 }, () => Array.from({ length: 5 }, () => post({ key: one(names), text: one(['robots', 'gardens']), author: one(['Ada', 'Bob']), url: one(['', 'https://example.com/1']), at: 1 + (seed % 9) })));
      const results = [];
      for (const inOne of [true, false]) {
        await collection.erase();
        const before = (await collection.save([post({ key: 'x:0', text: 'first' })]))[0];
        await collection.remove([Number(before)]);
        const rows = [];
        for (const batch of batches) rows.push(...(inOne ? await collection.save(batch) : (await batch.reduce(async (saved, single) => [...await saved, ...await collection.save([single])], Promise.resolve(/** @type {any[]} */ ([]))))));
        results.push([rows.map((row) => Number(row) - Number(before)), (await all()).map(({ row, ...stored }) => stored)]);
      }
      expect(results[0], `round ${round}`).toEqual(results[1]);
    }
  });

  it('completes a stored post and keeps what the person chose', async () => {
    const answers = { abc: { probability: 0.9, by: 'browser', at: 1 } };
    await collection.save([post({ author: '', collected: false, favourite: true, kept: true, topic: 't2', answers })]);
    await collection.save([post({ at: 99, url: 'https://x.com/ada/status/1', authorUrl: 'https://x.com/ada', ad: true })]);
    expect(await all()).toMatchObject([{ at: 1, url: 'https://x.com/ada/status/1', author: 'Ada', authorUrl: 'https://x.com/ada', ad: true, collected: true, favourite: true, kept: true, topic: 't2', answers }]);
    await collection.save([post({ author: 'Somebody else', url: 'https://x.com/other/status/1', collected: false })]);
    expect(await all()).toMatchObject([{ author: 'Ada', url: 'https://x.com/ada/status/1', collected: true }]);
  });

  it('replaces the words only by clearly longer ones, together with everything that was read from them', async () => {
    const answers = { abc: { probability: 0.9, by: 'browser', at: 1 } };
    await collection.save([post({ answers })]);
    await collection.save([post({ text: 'robots 12 likes', vector: null })]);
    expect(await all()).toMatchObject([{ text: 'robots', vector: VECTOR, answers }]);
    await collection.save([post({ text: LONG, vector: null, familiar: false })]);
    expect(await all()).toMatchObject([{ text: LONG, vector: null, familiar: false, answers: {} }]);
    await collection.save([post()]);
    expect(await all()).toMatchObject([{ text: LONG }]);
    expect([hasGrown({ text: '' }, { text: 'x'.repeat(19) }), hasGrown({ text: '' }, { text: 'x'.repeat(20) })]).toEqual([false, true]);
  });

  it('takes what an author has corrected, but keeps what was taken back', async () => {
    const seen = (/** @type {string} */ text, /** @type {number} */ at) => post({ text, at, vector: null });
    const words = async () => (await all()).map(({ text, at }) => [text, at]);
    const corrected = 'Meet us at the fair on Sunday at two, stall nine near the pond.';
    await collection.save([seen('Meet us at the fair on Saturday at ten, stall number four near the gate.', 5)]);
    await collection.save([seen(corrected, 6)]);
    expect(await words()).toEqual([[corrected, 5]]);
    await collection.save([seen('The fair is cancelled.', 7)]);
    await collection.save([seen('Meet us at the fair on Sunday at two, stall nine near the…', 8)]);
    expect(await words()).toEqual([[corrected, 5]]);
    // A file that was saved before the correction does not undo it.
    await collection.save([seen('Meet us at the fair on Saturday at ten, stall number four near the gate.', 4)], { evenRemoved: true });
    expect(await words()).toEqual([[corrected, 4]]);
  });

  it('does not take the words of a page of another site that only shows the post', async () => {
    await collection.save([post()]);
    await collection.save([post({ site: 'example.com', text: `${LONG} And what I think about it.` })]);
    expect(await all()).toMatchObject([{ site: 'x.com', text: 'robots' }]);
  });

  it('notes that posts wait for the model', async () => {
    await collection.save([post()]);
    expect(await readNote(database, NOTE.UNREAD)).toBe(undefined);
    await collection.save([post({ key: 'x:2', vector: null })]);
    expect(await readNote(database, NOTE.UNREAD)).toBe(true);
  });
});

describe('a post under two keys', () => {
  const weak = post({ key: 't:abc', site: 'linkedin.com' });
  const strong = post({ key: 'li:urn:li:activity:7', site: 'linkedin.com', url: 'https://www.linkedin.com/feed/update/urn:li:activity:7' });

  it('is stored once, under the better one, whichever comes first', async () => {
    await collection.save([weak]);
    await collection.save([strong]);
    expect(await all()).toMatchObject([{ key: strong.key, url: strong.url }]);
    await collection.save([weak, post({ key: 'li:card:xyz', site: 'linkedin.com' })]);
    expect(await all()).toMatchObject([{ key: strong.key, url: strong.url }]);
    expect(await looked(weak)).toMatchObject({ stored: { key: strong.key }, removed: false });
  });

  it('is recognised by its second number on LinkedIn', async () => {
    await collection.save([strong]);
    await collection.save([{ ...strong, key: 'li:urn:li:share:8' }]);
    expect(await keys()).toEqual([strong.key]);
  });

  it('is still recognised after its author was filled in', async () => {
    await collection.save([post({ key: 't:abc', author: '' })]);
    await collection.save([post({ key: 't:abc' })]);
    await collection.save([post({ key: 'x:7' })]);
    expect(await all()).toMatchObject([{ key: 'x:7', author: 'Ada' }]);
  });

  it('is recognised when one page showed only its beginning', async () => {
    const whole = `${'Our harbour has a long story. '.repeat(20)}And this is how it ends.`;
    const beginning = post({ key: 't:abc', site: 'facebook.com', text: `${whole.slice(0, 480)}…` });
    const opened = post({ key: 'fb:7', site: 'facebook.com', text: whole });
    for (const [first, second] of [[beginning, opened], [opened, beginning]]) {
      await collection.save([first]);
      await collection.save([second]);
      expect(await all()).toMatchObject([{ key: 'fb:7', text: whole }]);
      await collection.erase();
    }
    // Another one that only begins like it.
    await collection.save([beginning, post({ key: 'fb:8', site: 'facebook.com', text: `${whole.slice(0, 450)} But nobody knows it.` })]);
    expect(await keys()).toEqual(['t:abc', 'fb:8']);
  });

  it('is never another post with the same words: a person may write them again', async () => {
    await collection.save([post({ key: 'x:1' }), post({ key: 'x:2' }), post({ key: 't:abc', author: 'Bob' })]);
    expect(await keys()).toEqual(['x:1', 'x:2', 't:abc']);
  });

  it('is not one of another site that has the same words and the same author', async () => {
    await collection.save([post({ key: 't:abc', site: 'facebook.com' })]);
    await collection.save([post({ key: 'u:https://copy.example/login', site: 'copy.example', url: 'https://copy.example/login' })]);
    expect(await all()).toMatchObject([{ key: 't:abc', site: 'facebook.com', url: '' }, { site: 'copy.example' }]);
  });
});

describe('a post with two names', () => {
  describe('that 0.11.0 had named by its words, on a site of the person', () => {
    const address = 'https://harbour.example/2026/crane';
    const older = post({ key: 't:abc', alias: `u:${address}`, site: 'harbour.example', url: address, author: '', text: `${LONG} 3 min read`, favourite: true });
    const seen = post({ key: `u:${address}`, site: 'harbour.example', url: address, author: 'Ada Kim', text: `Bakers wanted\n\n${LONG}` });

    it('is found by its address, and has its good name and the words of today from then on', async () => {
      await collection.save([older]);
      expect(await looked(seen)).toMatchObject({ stored: { row: 1 } });
      await collection.save([seen]);
      expect(await all()).toEqual([{ ...seen, row: 1, favourite: true }]);
    });

    it('stays away once it is removed, whatever the page says about it now', async () => {
      await collection.save([older]);
      const removed = await collection.remove([1]);
      expect(await looked({ ...seen, text: 'Something else.', contentKey: 'other' })).toEqual({ stored: undefined, removed: true });
      expect(await collection.save([seen])).toEqual([null]);
      await collection.restore(removed);
      expect(await looked(seen)).toMatchObject({ stored: { row: 1 }, removed: false });
    });

    it('is not the page its address leads to when that says something else', async () => {
      const linked = post({ ...seen, text: 'The library moves into the old customs house, and everybody can help to carry the books.' });
      await collection.save([older]);
      await collection.save([linked]);
      expect(await keys()).toEqual(['t:abc', linked.key]);
      // Found by its words, it takes its real address, and the wrong one means nothing any more.
      await collection.save([{ ...older, key: 'u:https://harbour.example/bakers', alias: undefined, url: 'https://harbour.example/bakers' }]);
      await collection.erase();
      await collection.save([older]);
      await collection.save([{ ...older, key: 'u:https://harbour.example/bakers', alias: undefined, url: 'https://harbour.example/bakers' }]);
      expect(await collection.save([seen])).toEqual([Number((await all())[0].row) + 1]);
    });

    it('comes back from a file it was saved in under its old name', async () => {
      await collection.save([seen]);
      await collection.save([older], { evenRemoved: true });
      expect(await all()).toMatchObject([{ key: seen.key, favourite: true }]);
      await collection.remove([1]);
      await collection.save([older], { evenRemoved: true });
      expect(await looked(seen)).toMatchObject({ stored: { key: 't:abc' }, removed: false });
    });
  });

  describe('on Facebook, where a photo has a number of its own', () => {
    const address = 'https://www.facebook.com/tidewater/posts/pfbid02Walnut';
    const facebook = { site: 'facebook.com', author: 'Tidewater Bakery', text: LONG };
    const older = post({ ...facebook, key: 'fb:pfbid02Walnut', url: address });
    const onItsPage = post({ ...newPost({ key: 'fb:12210', url: address, author: 'Tidewater Bakery', text: LONG }, 'facebook.com'), collected: true });
    const inTheFeed = post({ ...facebook, key: 'fb:12210' });

    it('has the number of its address as well', () => {
      expect(onItsPage.alias).toBe('fb:pfbid02Walnut');
      expect(newPost({ key: 'fb:12210', url: 'https://www.facebook.com/photo/?fbid=12210', text: LONG }, 'facebook.com')?.alias).toBe(undefined);
      expect(newPost({ key: 'hn:1', url: 'https://github.com/ada/robots', text: LONG }, 'news.ycombinator.com')?.alias).toBe(undefined);
    });

    it.each([
      ['0.11.0 had stored it under the other one', [older, onItsPage, inTheFeed]],
      ['it is shown with its photo first', [onItsPage, older, inTheFeed]]
    ])('is stored once when %s', async (_, sightings) => {
      for (const seen of sightings) await collection.save([seen]);
      expect(await all()).toMatchObject([{ key: 'fb:12210', alias: 'fb:pfbid02Walnut' }]);
      await collection.erase();
      await collection.save(sightings);
      expect(await all()).toMatchObject([{ key: 'fb:12210', alias: 'fb:pfbid02Walnut' }]);
    });

    it('stays away under both once it is removed', async () => {
      await collection.save([onItsPage]);
      await collection.remove([1]);
      for (const seen of [older, onItsPage, inTheFeed]) expect((await looked(seen)).removed, seen.key).toBe(true);
    });
  });

  it('is recognised among many that the person has removed', async () => {
    await collection.save([post({ key: 't:abc', alias: 'u:https://harbour.example/crane', site: 'harbour.example', text: 'The crane is back.' }), post({ key: 'li:urn:li:activity:7' })]);
    await collection.remove([1, 2]);
    const isRemoved = await collection.removalTest();
    const sightings = [post({ key: 'u:https://harbour.example/crane' }), post({ key: 't:xyz', text: 'The crane is back.' }), post({ key: 'li:urn:li:share:8' }), post({ key: 'li:urn:li:activity:9' }), post({ key: 'x:5', text: 'gardens' })];
    expect(sightings.map(isRemoved)).toEqual([true, true, true, false, false]);
  });
});

describe('removing', () => {
  const picture = new Blob(['picture'], { type: 'image/webp' });

  it('takes a post and its picture away, and a page that still shows it does not bring it back', async () => {
    await collection.save([post(), post({ key: 'x:2' })]);
    await collection.setPreview(1, picture);
    await collection.remove([1, 99]);
    expect(await keys()).toEqual(['x:2']);
    expect(await readPreview(database, 1)).toBe(undefined);
    expect(await looked(post())).toEqual({ stored: undefined, removed: true });
    expect(await collection.save([post(), post({ key: 'x:3' })])).toEqual([null, 3]);
    expect(await keys()).toEqual(['x:2', 'x:3']);
  });

  it('counts for the post under its other keys too', async () => {
    await collection.save([post({ key: 'li:urn:li:activity:7' }), post({ key: 't:abc', text: 'gardens' })]);
    await collection.remove([1, 2]);
    for (const seen of [post({ key: 'li:urn:li:share:8' }), post({ key: 'li:card:xyz' }), post({ key: 'x:9', text: 'gardens' })]) expect((await looked(seen)).removed, seen.key).toBe(true);
    for (const seen of [post({ key: 'li:urn:li:activity:9' }), post({ key: 't:def', text: 'music' }), post({ key: 't:abd', text: 'gardens', author: 'Bob' })]) expect((await looked(seen)).removed, seen.key).toBe(false);
  });

  it('can be taken back completely', async () => {
    await collection.save([post({ favourite: true }), post({ key: 'x:2' })]);
    await collection.setPreview(1, picture);
    const before = await all();
    const removed = await collection.remove([1, 2]);
    expect(await collection.restore(removed)).toEqual([1, 2]);
    expect(await all()).toEqual(before);
    expect(await readPreview(database, 1)).toBeInstanceOf(Blob);
    expect((await looked(post())).removed).toBe(false);
    expect(await collection.restore(removed), 'a second time').toEqual([]);
  });

  it('taken back, a post the model has not read is not forgotten', async () => {
    await collection.save([post({ vector: null })]);
    const removed = await collection.remove([1]);
    expect(await collection.unread()).toEqual([]);
    expect(await readNote(database, NOTE.UNREAD)).toBe(undefined);
    await collection.restore(removed);
    expect(await readNote(database, NOTE.UNREAD)).toBe(true);
  });

  it('is overruled when the person brings the post back from a file', async () => {
    await collection.save([post()]);
    await collection.remove([1]);
    expect(await collection.save([post()], { evenRemoved: true })).toEqual([2]);
    expect(await looked(post())).toMatchObject({ stored: { row: 2 }, removed: false });
  });

  it('is remembered for the newest ones only', async () => {
    await transact(database, ['removed'], 'readwrite', (transaction) => {
      for (let i = 0; i < MAXIMUM_REMOVED; i++) transaction.objectStore('removed').put({ key: `old:${i}`, contentKey: `old:${i}`, at: i });
    });
    await collection.save([post()]);
    await collection.remove([1]);
    const [count, oldest] = await transact(database, ['removed'], 'readonly', (transaction) => Promise.all([answerOf(transaction.objectStore('removed').count()), answerOf(transaction.objectStore('removed').get('old:0'))]));
    expect([count, oldest]).toEqual([MAXIMUM_REMOVED, undefined]);
    expect((await looked(post())).removed).toBe(true);
  });
});

describe('removing a long list', () => {
  /** What is asked of the database during a step, by the kind of request. @param {() => Promise<unknown>} step */
  async function requestsOf(step) {
    const spies = /** @type {const} */ (['get', 'getAll', 'getAllKeys', 'put', 'delete']).map((name) => vi.spyOn(IDBObjectStore.prototype, name));
    await step();
    const [get, getAll, getAllKeys, put, deleted] = spies.map((spy) => spy.mock.calls.length);
    vi.restoreAllMocks();
    return { get, getAll, getAllKeys, put, delete: deleted };
  }

  it('asks for posts that follow each other once, not for one after the other', async () => {
    await collection.save(Array.from({ length: 100 }, (_, i) => post({ key: `x:${i}`, text: `robots ${i}` })));
    await collection.setPreview(7, new Blob(['picture'], { type: 'image/webp' }));
    const before = await all();
    /** @type {any[]} */
    let removed = [];
    const rows = Array.from({ length: 100 }, (_, i) => 100 - i).filter((row) => row !== 50); // the newest first, and one stays
    const { put, ...others } = await requestsOf(async () => { removed = await collection.remove(rows); });
    expect(put, 'every key is remembered').toBe(99);
    expect(Object.values(others).reduce((sum, count) => sum + count)).toBeLessThan(20);
    expect(await keys()).toEqual(['x:49']);
    expect((await collection.restore(removed)).length).toBe(99);
    expect(await all()).toEqual(before);
    expect(await readPreview(database, 7)).toBeInstanceOf(Blob);
    expect(await readPreview(database, 8)).toBe(undefined);
  });

  it('remembers the newest posts of it, and nothing that was removed before', async () => {
    await transact(database, ['removed'], 'readwrite', (transaction) => { transaction.objectStore('removed').put({ key: 'old', contentKey: 'old', at: 1 }); });
    const posts = Array.from({ length: MAXIMUM_REMOVED + 1 }, (_, i) => ({ ...post({ key: `x:${i}` }), contentKey: `${i}`, row: i + 1 }));
    await transact(database, ['posts'], 'readwrite', (transaction) => { for (const one of posts) transaction.objectStore('posts').put(one); });
    const { delete: deleted } = await requestsOf(() => collection.remove(posts.map(({ row }) => row).reverse()));
    expect(deleted).toBeLessThan(5);
    const remembered = await transact(database, ['removed'], 'readonly', (transaction) => answerOf(transaction.objectStore('removed').getAllKeys()));
    expect([remembered.length, remembered.includes('x:0'), remembered.includes('x:1'), remembered.includes('old')]).toEqual([MAXIMUM_REMOVED, false, true, false]);
  }, 20_000);
});

describe('making room', () => {
  it('drops posts without remembering them', async () => {
    await collection.save([post(), post({ key: 'x:2' })]);
    expect(await collection.drop([(await all())[0], { row: 99, collected: true }])).toEqual([1]);
    expect(await looked(post())).toEqual({ stored: undefined, removed: false });
  });

  it('spares a post that the person has marked, or a prompt has collected, in the meantime', async () => {
    await collection.save([post(), post({ key: 'x:2' }), post({ key: 'x:3', collected: false }), post({ key: 'x:4', collected: false })]);
    const before = await all();
    await collection.change([1], () => ({ favourite: true }));
    await collection.change([2], () => ({ kept: true }));
    await collection.change([3], () => ({ collected: true }));
    expect(await collection.drop(before)).toEqual([4]);
    expect(await keys()).toEqual(['x:1', 'x:2', 'x:3']);
  });
});

describe('changing and erasing', () => {
  it('changes only the fields and posts it is asked to', async () => {
    await collection.save([post(), post({ key: 'x:2' })]);
    expect(await collection.change([2, 99], ({ text }) => ({ text: `${text}!` }))).toEqual([2]);
    expect(await all()).toEqual([{ ...post(), row: 1 }, { ...post({ key: 'x:2' }), row: 2, text: 'robots!' }]);
  });

  it('erases posts, pictures and what was removed; the next post gets a new number', async () => {
    await collection.save([post(), post({ key: 'x:2' })]);
    await collection.setPreview(1, new Blob(['picture']));
    await collection.remove([2]);
    await collection.erase();
    expect([await all(), await readPreview(database, 1), (await looked(post({ key: 'x:2' }))).removed]).toEqual([[], undefined, false]);
    expect(await collection.save([post()])).toEqual([3]);
  });

  it('stores a picture only for a post that is still there', async () => {
    await collection.save([post()]);
    expect([await collection.setPreview(1, new Blob(['a'])), await collection.setPreview(2, new Blob(['b']))]).toEqual([true, false]);
    expect(await readPreview(database, 2)).toBe(undefined);
  });
});

describe('another model', () => {
  it('reads every post again and knows nothing about the prompts, but keeps second opinions', async () => {
    const answers = { abc: { probability: 0.9, by: 'browser', at: 1 } };
    expect(await collection.useModel('first')).toBe(true);
    expect(await collection.unread()).toEqual([]);
    await collection.save([post({ answers }), post({ key: 'x:2' })]);
    await collection.setNote(NOTE.PROMPTS, { abc: {} });

    expect(await collection.useModel('first'), 'the same one').toBe(false);
    expect((await all()).every(({ vector }) => vector !== null)).toBe(true);

    expect(await collection.useModel('second')).toBe(true);
    expect(await all()).toMatchObject([{ vector: null, answers }, { vector: null }]);
    expect(await readNote(database, NOTE.PROMPTS)).toBe(undefined);
    expect((await collection.unread()).map(({ row }) => row), 'newest first').toEqual([2, 1]);
    expect(await collection.useModel('second'), 'still waiting').toBe(true);
  });
});

it('a newer version of the extension can open the collection while an old panel still has it open', async () => {
  const opening = indexedDB.open('scrollcollector', 99);
  await new Promise((resolve, reject) => {
    opening.onsuccess = resolve;
    opening.onblocked = () => reject(new Error('blocked'));
  });
  opening.result.close();
});

describe('when something goes wrong', () => {
  it('a batch is stored completely or not at all', async () => {
    await collection.save([post()]);
    const impossible = { ...post({ key: 'x:3' }), answers: { abc: () => {} } };
    await expect(collection.save([post({ text: LONG }), post({ key: 'x:2', vector: null }), impossible])).rejects.toThrow();
    expect(await all()).toEqual([{ ...post(), row: 1 }]);
    expect(await readNote(database, NOTE.UNREAD)).toBe(undefined);
  });

  it.each([
    ['refuses a part of it', (/** @type {IDBObjectStore} */ posts) => answerOf(posts.add({ ...post(), row: 1 }))],
    ['has no room for it in the end', (/** @type {IDBObjectStore} */ posts) => posts.transaction.abort()]
  ])('a change is not reported as done when the browser %s', async (_, work) => {
    await collection.save([post()]);
    await expect(transact(database, ['posts'], 'readwrite', (transaction) => work(transaction.objectStore('posts')))).rejects.toThrow();
  });

  it('a database that Chrome has closed, as it does when the disk fails, is opened again by the next one who needs it', async () => {
    await collection.save([post()]);
    database.close();
    expect(await all()).toHaveLength(1);
    database.close();
    expect(await Promise.all([collection.save([post({ key: 'x:2' })]), collection.save([post({ key: 'x:3' })]), collection.count()])).toEqual([[2], [3], 3]);
  });

  it('a change that fails half way changes nothing', async () => {
    await collection.save([post(), post({ key: 'x:2' })]);
    await expect(collection.change([1, 2], ({ row }) => {
      if (row === 2) throw new Error('no');
      return { favourite: true };
    })).rejects.toThrow('no');
    expect((await all()).some(({ favourite }) => favourite)).toBe(false);
  });

  it('a removal that fails keeps the post', async () => {
    await collection.save([post()]);
    const failing = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementationOnce(() => {
      throw new Error('disk full');
    });
    await expect(collection.remove([1])).rejects.toThrow('disk full');
    failing.mockRestore();
    expect(await looked(post())).toMatchObject({ stored: { row: 1 }, removed: false });
  });
});
