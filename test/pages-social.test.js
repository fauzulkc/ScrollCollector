// @vitest-environment happy-dom
/**
 * What the page reader takes from LinkedIn, X, Facebook, Instagram and YouTube. The pages in fixtures/pages are built
 * like the real ones; their names and words are invented.
 */
import fs from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
import { answerFor, sharedName } from '../content/linkedin-bridge.js';
import { facebook } from '../content/sites/facebook.js';
import { instagram } from '../content/sites/instagram.js';
import { linkedin } from '../content/sites/linkedin.js';
import { x } from '../content/sites/x.js';
import { youtube } from '../content/sites/youtube.js';
import { identityOfText } from '../lib/identity.js';

/** @typedef {import('../content/site.js').PageSite} PageSite */

/** Every page with posts. */
const PAGES = /** @type {[string, PageSite, string][]} */ ([
  ['linkedin.html', linkedin, 'https://www.linkedin.com/feed/'],
  ['linkedin-post.html', linkedin, 'https://www.linkedin.com/feed/update/urn:li:activity:7513000000000000101/'],
  ['linkedin-classic.html', linkedin, 'https://www.linkedin.com/feed/'],
  ['linkedin-jobs.html', linkedin, 'https://www.linkedin.com/jobs/'],
  ['x.html', x, 'https://x.com/home'],
  ['x-post.html', x, 'https://x.com/ninaokafor/status/2001000000000000101'],
  ['x-classic.html', x, 'https://x.com/home'],
  ['facebook.html', facebook, 'https://www.facebook.com/'],
  ['facebook-post.html', facebook, 'https://www.facebook.com/harbourstreetbakery/posts/pfbid02HarbourLoaf1'],
  ['facebook-classic.html', facebook, 'https://www.facebook.com/'],
  ['instagram.html', instagram, 'https://www.instagram.com/'],
  ['instagram-post.html', instagram, 'https://www.instagram.com/p/DAbC123xyz/'],
  ['youtube.html', youtube, 'https://www.youtube.com/results?search_query=bread+oven'],
  ['youtube-watch.html', youtube, 'https://www.youtube.com/watch?v=Kx3vQ2mTzA0'],
  ['youtube-shorts.html', youtube, 'https://www.youtube.com/shorts/Ab1Cd2Ef3Gh'],
  ['youtube-channel.html', youtube, 'https://www.youtube.com/@millnorth/videos']
]);

/** As Chrome does it in an open tab: it takes the text of the function, and nothing else, into the page. */
new Function('name', `(${answerFor})(name)`)(sharedName('a name that nobody can guess'));

/** @param {string} file */
const contentOf = (file) => fs.readFileSync(`${import.meta.dirname}/fixtures/pages/${file}`, 'utf8');

/** Opens a page the way a browser does, scripts included. @param {string} file */
function open(file) {
  const [, , address] = PAGES.find(([name]) => name === file);
  window.happyDOM.setURL(address);
  document.documentElement.innerHTML = contentOf(file);
  for (const script of document.querySelectorAll('script')) new Function(script.textContent)();
}

/** Everything that is taken from the open page, from top to bottom. @param {PageSite} site */
const read = (site) => Array.from(document.querySelectorAll(site.posts), (post) => site.read(post, location)).filter(Boolean);

/** @param {string} file */
function postsOf(file) {
  open(file);
  return read(PAGES.find(([name]) => name === file)[1]);
}

describe('LinkedIn', () => {
  /** @param {string} number @param {string} profile @param {string} author @param {string} text @param {object} [more] */
  const by = (number, profile, author, text, more) => ({
    key: `li:urn:li:${number}`, url: `https://www.linkedin.com/feed/update/urn:li:${number}/`, author, authorUrl: `https://www.linkedin.com/${profile}`, text, ad: false, image: '', ...more
  });
  const picture = (name) => ({ image: `https://media.licdn.com/dms/image/v2/D4E22/feedshare-shrink_800/0/${name}?e=1` });

  test('the feed of 2026: the number of a post comes from the page itself, through the bridge', () => {
    expect(postsOf('linkedin.html')).toEqual([
      by('activity:7513000000000000001', 'in/jane-kim-0a1b2c/', 'Jane Kim', 'A radio from 1958 came in on Monday.\n\nIt needed one capacitor and a good clean. #repair 📻', picture('radio')),
      by('ugcPost:7513000000000000002', 'company/tidal-power-lab', 'Tidal Power Lab', 'Turbine two has turned for a hundred days without a stop.'),
      by('activity:7513000000000000003', 'in/priya-raman-9/', 'Priya Raman',
        'My students ask me every week whether it is too late to start.\n\n“Twenty minutes a day beat two hours on a Sunday in our ten-year study.” (Polyglot Research)'),
      by('activity:7513000000000000004', 'in/ola-berg-3/', 'Ola Berg', '“We closed the last coal boiler at noon. It was quieter than I expected.” (Mateo Cruz)', picture('boiler')),
      by('', 'company/contoso-cloud', 'Contoso Cloud', 'Cut your cloud bill by a third. See the savings in one place.', { key: 'li:card:Tok6PqR', url: '', ad: true }),
      by('', 'in/ada-lindgren-8/', 'Ada Lindgren', 'Four hundred tulips are in the ground. Now we wait.', { key: 'li:card:Tok7StU', url: '' })
    ]);
  });

  test('the bridge says nothing that is not asked, runs no function of the page and keeps its mistakes to itself', () => {
    open('linkedin.html');
    const [card] = document.querySelectorAll('[role="listitem"]');
    const number = 'urn:li:activity:7513000000000000001';
    const answers = [];
    card.addEventListener(sharedName(), ({ detail }) => detail && answers.push(detail));
    const ask = () => {
      answers.length = 0;
      card.dispatchEvent(new CustomEvent(sharedName()));
      return [...answers];
    };
    expect(ask()).toEqual([number]);
    const looked = vi.fn(() => 'urn:li:activity:7513000000000000055');
    card['__reactProps$trap'] = Object.defineProperty({}, 'updateUrn', { enumerable: true, get: looked });
    expect(ask()).toEqual([number]);
    expect(looked).not.toHaveBeenCalled();
    card['__reactProps$trap'] = new Proxy({}, { ownKeys() { throw new Error('A mistake of the page'); } });
    expect(ask()).toEqual([]);
    for (const name of ['scrollcollector:which-post', 'scrollcollector:meeting', '']) card.dispatchEvent(new CustomEvent(name));
    expect(answers).toEqual([]);
  });

  test('without the bridge a post has a name, but no address', () => {
    const place = Symbol.for('name of the questions to the helper');
    const name = globalThis[place];
    try {
      delete globalThis[place];
      expect(postsOf('linkedin.html')[0]).toMatchObject({ key: 'li:card:Tok1AbC', url: '', author: 'Jane Kim' });
    } finally {
      globalThis[place] = name;
    }
  });

  test('the page of one post, whose comments are not posts', () => {
    expect(postsOf('linkedin-post.html')).toEqual([by('activity:7513000000000000101', 'in/jane-kim-0a1b2c/', 'Jane Kim', 'A radio from 1958 came in on Monday.')]);
  });

  test('the feed before 2026', () => {
    expect(postsOf('linkedin-classic.html')).toEqual([
      by('activity:7301000000000000001', 'in/amelie-durand', 'Amélie Durand', 'Dinner at a place with eleven seats and no menu.\n\nThe leeks were burned on purpose. #cooking', picture('leeks')),
      by('activity:7301000000000000003', 'in/priya-raman-9', 'Priya Raman',
        'My students ask me every week whether it is too late to start.\n\n“Twenty minutes a day beat two hours on a Sunday in our ten-year study.” (Polyglot Research)'),
      by('activity:7301000000000000006', 'company/contoso-cloud/', 'Contoso Cloud', 'Cut your cloud bill by a third. See the savings in one place.', { ad: true }),
      by('ugcPost:7301000000000000444', 'company/fernweh-tents/', 'Fernweh Tents', 'A tent that one person can put up in the rain.', { ad: true })
    ]);
  });

  test('job listings: the company is the author, the words are the title and the place', () => {
    const job = (number, author, text) => ({ key: `li:job:${number}`, url: `https://www.linkedin.com/jobs/view/${number}/`, author, authorUrl: '', text, ad: false, image: '' });
    expect(postsOf('linkedin-jobs.html')).toEqual([
      job('4012345678', 'Tower Works', 'Clockmaker, night shift\nLeeds, United Kingdom (On-site)'),
      job('4087654321', 'House of Small Machines', 'Museum technician\nRemote'),
      job('4055555555', 'Acme Maps', 'Map engraver\nPorto, Portugal (Hybrid)')
    ]);
  });
});

describe('X', () => {
  /** @param {string} number @param {string} account @param {string} author @param {string} text @param {object} [more] */
  const by = (number, account, author, text, more) => ({
    key: `x:${number}`, url: `https://x.com/${account}/status/${number}`, author, authorUrl: `https://x.com/${account}`, text, ad: false, image: '', ...more
  });

  test('the feed of 2026: emoji, links, quotes, reposts, answers, an ad, the video of somebody else', () => {
    expect(postsOf('x.html')).toEqual([
      by('2001000000000000001', 'nadiabrandt', 'Nadia Brandt', 'Day 40 on the roof: the first tomatoes are red 🍅\n\nSeed list: rooftop.example/seeds #gardening',
        { image: 'https://pbs.twimg.com/media/Gtomato1.jpg?format=jpg&name=small' }),
      by('2001000000000000002', 'theolindqvist', 'Theo Lindqvist', '🎉🎉🎉'),
      by('2001000000000000003', 'ivycastellan', 'Ivy Castellan',
        'Exactly this. Everyone on the council should read it.\n\n“The new ferry timetable leaves the north quay without a late boat on weekdays.” (Harbour Watch)'),
      by('2001000000000000004', 'milogrant', 'Milo Grant', '“Apricots are three weeks early this year, and the growers are short of pickers.” (Orchard Daily)',
        { image: 'https://pbs.twimg.com/media/Gapricot.jpg?format=jpg&name=small' }),
      by('2001000000000000005', 'kiteweather', 'Kite Weather', 'Steady wind from the west until Sunday, strong enough for beginners.'),
      by('2001000000000000006', 'sanaiqbal', 'Sana Iqbal', 'The forecast app has this under settings, on the second page.'),
      by('2001000000000000007', 'larkspurbeds', 'Larkspur Beds', 'Sleep on it for a hundred nights. Send it back if you do not like it.',
        { ad: true, image: 'https://pbs.twimg.com/card_img/700/bed?format=jpg&name=small' }),
      by('2001000000000000009', 'theolindqvist', 'Theo Lindqvist', 'Watch the second dancer from the left.',
        { image: 'https://pbs.twimg.com/amplify_video_thumb/2000900/img/steps.jpg' }),
      by('2001000000000000010', 'sanaiqbal', 'Sana Iqbal', 'I knew they would take this down again.')
    ]);
  });

  test.each(['x.html', 'x-classic.html'])('%s: a post whose name is still missing is read when it is complete', (file) => {
    const all = postsOf(file);
    const post = document.querySelectorAll(x.posts)[1];
    const name = post.querySelector('[id$="-author"], [data-testid="User-Name"]');
    const [place, whole] = [document.createComment(''), name.cloneNode(true)];
    name.replaceChildren(place);
    expect(x.read(post, location)).toBe(null);
    name.replaceWith(whole);
    expect(read(x)).toEqual(all);
  });

  test('the page of one post and an answer to it', () => {
    expect(postsOf('x-post.html')).toEqual([
      by('2001000000000000101', 'ninaokafor', 'Nina Okafor',
        'We moved the library catalogue off the old server on Friday. Nobody noticed, which was the goal.\n\n“Nineteen years without a restart. Tonight it goes dark.” (Old Server Fans)'),
      by('2001000000000000102', 'felixmoreau', 'Félix Moreau', 'I noticed. The search finally ignores accents, thank you!')
    ]);
  });

  test('the feed before 2026', () => {
    expect(postsOf('x-classic.html')).toEqual([
      by('1890000000000000101', 'priyakapoor', 'Priya Kapoor', 'Big news: our ferry route opens in March 🚢👩🏽‍✈️\n\nTickets: northferry.example/tickets',
        { image: 'https://pbs.twimg.com/media/Gferry.jpg?format=jpg&name=small' }),
      by('1890000000000000102', 'dwhitfield', 'Dana Whitfield',
        'I will never plant mint in open ground again.\n\n“One root of mint, two summers later: nine square metres.” (Allotment Notes)',
        { image: 'https://pbs.twimg.com/media/Gmint.jpg?format=jpg&name=small' }),
      by('1890000000000000103', 'hugolaurent', 'Hugo Laurent', '“Highest water of the year on Saturday, a little after nine.” (Tide Tables)'),
      by('1890000000000000104', 'marisolvega', 'Marisol Vega 🌻', '🥳🥳', { image: 'https://pbs.twimg.com/media/Gsunflower.jpg?format=jpg&name=small' }),
      by('1890000000000000105', 'bensaltash', 'Ben Saltash', 'Will there be room for bicycles below deck?'),
      by('1890000000000000106', 'acmeanalytics', 'Acme Analytics', 'Dashboards your whole team understands. Try it for thirty days.',
        { ad: true, image: 'https://pbs.twimg.com/card_img/701/acme?format=jpg&name=small' })
    ]);
  });
});

describe('Facebook', () => {
  /** @param {string} address @param {string} profile @param {string} author @param {string} text @param {object} [more] */
  const by = (address, profile, author, text, more) => ({
    key: `fb:${/(pfbid\w+|\d+)\/?$/.exec(address)?.[1]}`, url: `https://www.facebook.com/${address}`, author, authorUrl: `https://www.facebook.com/${profile}`, text, ad: false, image: '', ...more
  });
  /** A post without an address of its own. */
  const unaddressed = (profile, author, text, more) => by('', profile, author, text, { key: identityOfText(text, author).key, url: '', ...more });
  const picture = (name) => ({ image: `https://scontent-lhr.xx.fbcdn.net/v/${name}` });

  test('the feed of 2026: words that are names of buttons, longer comments, shares, a group, an ad', () => {
    const otters = '“Two otters under the weir this morning, the first since we started counting.” (River Watch North)';
    expect(postsOf('facebook.html')).toEqual([
      by('harbourstreetbakery/posts/pfbid02HarbourLoaf1', 'harbourstreetbakery', 'Harbour Street Bakery',
        'Comments are open: which loaf should come back in January?\nFollowing last week\'s storm we will likely open late on Monday. Share this with your neighbours 🥖',
        { key: 'fb:122100000000001', ...picture('t39.30808-6/200_loaves.jpg?stp=dst-jpg') }),
      by('photo/?fbid=122200000000002', 'profile.php?id=100000000000002', 'Lena Ortiz', 'Short note about the choir rehearsal moving to Tuesday.', picture('t39.30808-6/201_choir.jpg')),
      by('tomas.reyes.77/posts/pfbid02TomasBridge', 'tomas.reyes.77', 'Tomás Reyes',
        'This is the bridge I was telling you about.\n\n“The iron bridge in 1911, one week before the first tram crossed it.” (Old Town Archive)', picture('t39.30808-6/202_bridge.jpg')),
      unaddressed('ingrid.solheim.9', 'Ingrid Solheim', otters, picture('t39.30808-6/203_river.jpg')),
      unaddressed('paul.nkemelu.3', 'Paul Nkemelu', otters),
      by('groups/balconygardens/posts/7700000000000005/', 'profile.php?id=100000000000005', 'Jonas Weber',
        'North side, week 9 of #growwithus\n\nMy basil keeps dying on the north side. What grows there without sun? Thanks to Ada Lindgren for the mint.'),
      unaddressed('ola.berg.40', 'Ola Berg', 'Did anybody else hear the thunder at four? Last time it ended like this: facebook.com/oldmillmuseum/posts/77880011'),
      unaddressed('fernwehtents', 'Fernweh Tents', 'A tent that one person can put up in the rain. Free returns until March.', { ad: true, ...picture('t45.1600-4/205_tent.jpg') }),
      unaddressed('glowkitchens', 'Glow Kitchens', 'A kitchen in nine days. We measure for free.', { ad: true })
    ]);
  });

  test('a link about ads in the words or in a comment does not make a post an ad', () => {
    const link = '<a href="https://www.facebook.com/ads/about/">How to report an ad</a>';
    for (const file of ['facebook.html', 'facebook-classic.html']) {
      const before = postsOf(file).map(({ ad }) => ad);
      for (const words of document.querySelectorAll('[data-ad-rendering-role="story_message"], [data-ad-preview="message"], [data-ad-comet-preview="message"]')) words.insertAdjacentHTML('beforeend', ` ${link}`);
      for (const post of document.querySelectorAll('[aria-posinset], [role="article"]')) post.insertAdjacentHTML('beforeend', `<div role="article"><a href="/hal.ito.12">Hal Ito</a><div dir="auto">${link}</div></div>`);
      expect(read(facebook).map(({ ad }) => ad), file).toEqual(before);
    }
  });

  test('an opened post has the key it has in the feed, and only this post has its address; comments and a post that is being written are left out', () => {
    expect(postsOf('facebook-post.html')).toEqual([
      by('harbourstreetbakery/posts/pfbid02HarbourLoaf1', 'harbourstreetbakery', 'Harbour Street Bakery', 'Comments are open: which loaf should come back in January?',
        { key: 'fb:122100000000001', ...picture('t39.30808-6/200_loaves.jpg?stp=dst-jpg') }),
      unaddressed('hal.ito.12', 'Hal Ito', 'The lake froze over on the one day I had no skates with me.')
    ]);
  });

  test('the feed before 2026', () => {
    expect(postsOf('facebook-classic.html')).toEqual([
      by('bistro.verdant/posts/pfbid02BistroMenu', 'bistro.verdant', 'Bistro Verdant', 'The autumn menu starts on Friday: mushroom soup, duck with blackberries…'),
      by('nora.quist.6/posts/pfbid02NoraSoup', 'nora.quist.6', 'Nora Quist', 'Who comes along?\n\n“The autumn menu starts on Friday.” (Bistro Verdant)')
    ]);
  });
});

describe('Instagram', () => {
  /** @param {string} path @param {string} author @param {string} text @param {string} picture @param {object} [more] */
  const by = (path, author, text, picture, more) => ({
    key: `ig:${path.split('/')[1]}`, url: `https://www.instagram.com/${path}/`, author, authorUrl: `https://www.instagram.com/${author}/`, text, ad: false, image: `https://scontent-lhr.cdninstagram.com/v/${picture}`, ...more
  });

  test('the feed: the caption is the text, a post without one is left out, whoever wrote the comment below it', () => {
    const train = 'Fall asleep in Vienna, wake up by the sea. Nights from 49 euros.';
    expect(postsOf('instagram.html')).toEqual([
      by('p/DAbC123xyz', 'lena.bakes', 'A crust like this needs steam, not magic 🍞\n\nShare your own tricks below. Thanks @mill.north for the flour.\n#sourdough #baking', 't51.82787-15/400_crust.jpg?stp=dst-jpg_e35'),
      by('p/DAbC456uvw', 'lena.bakes', 'The oven is older than I am.', 't51.71878-15/401_oven.jpg'),
      by('', 'slowtravel.rail', train, 't45.1600-4/404_train.jpg', { ...identityOfText(train, 'slowtravel.rail'), ad: true }),
      by('reel/DAbC800lmn', 'anna.on.ice', 'First jump after the plaster came off. Following doctor\'s orders, mostly.', 't51.71878-15/405_rink.jpg')
    ]);
  });

  test('the word that marks an ad counts at the top of a post only, not in the caption or a comment', () => {
    const ads = () => read(instagram).map(({ ad }) => ad);
    expect(postsOf('instagram.html').map(({ ad }) => ad)).toEqual([false, false, true, false]);
    const label = Array.from(document.querySelectorAll('span')).find((span) => span.textContent.trim() === 'Sponsored' && !span.querySelector('span'));
    for (const word of ['Ad', 'Anzeige', 'Anuncio', 'বিজ্ঞাপন']) {
      label.textContent = word;
      expect(ads(), word).toEqual([false, false, true, false]);
    }
    for (const post of document.querySelectorAll('article')) post.insertAdjacentHTML('beforeend', '<div><a href="/hal.ito/">hal.ito</a> <span>Ad</span> <span>Sponsored</span></div>');
    expect(ads()).toEqual([false, false, true, false]);
  });

  test('the page of one post, with a caption and without', () => {
    expect(postsOf('instagram-post.html')).toEqual([
      by('p/DAbC123xyz', 'lena.bakes', 'A crust like this needs steam, not magic 🍞\n\nShare your own tricks below.', 't51.82787-15/400_crust.jpg')
    ]);
  });
});

describe('YouTube', () => {
  /** @param {string} video @param {string} author @param {string} handle @param {string} text @param {object} [more] */
  const by = (video, author, handle, text, more) => ({
    key: `yt:${video}`, url: `https://www.youtube.com/watch?v=${video}`, author, authorUrl: handle && `https://www.youtube.com/${handle}`, text, ad: false, image: `https://i.ytimg.com/vi/${video}/mqdefault.jpg`, ...more
  });
  const oven = 'Building a bread oven from river clay';

  test('cards of videos and Shorts of every kind, with the channel that is shown, but not of playlists', () => {
    expect(postsOf('youtube.html')).toEqual([
      by('Kx3vQ2mTzA0', 'Mill North', '@millnorth', oven),
      by('Lm9xR4sUvB1', 'Flour and Fire', '', 'Three bakers, one flour'),
      by('Ab1Cd2Ef3Gh', '', '', 'Dough in 40 seconds', { url: 'https://www.youtube.com/shorts/Ab1Cd2Ef3Gh' }),
      by('Oo1qT6uWxD3', 'Clay and Patience', '@clayandpatience', 'Why my first oven cracked'),
      by('Qq3sV8wYzF5', 'Flour and Fire and Mill North', '', 'We baked in a volcano'),
      by('Pp2rU7vXyE4', 'Pocket Ovens', '', 'The oven you can carry', { ad: true })
    ]);
  });

  test('a video on its own page with its description, the comments as posts of their own, the playlist and the videos beside it', () => {
    const comment = (id) => ({ key: `yt:c:${id}`, url: `https://www.youtube.com/watch?v=Kx3vQ2mTzA0&lc=${id}`, image: '' });
    expect(postsOf('youtube-watch.html')).toEqual([
      by('Kx3vQ2mTzA0', 'Mill North', '@millnorth', `${oven}\n\nClay from the river, sand from the yard, and a week of rain.\nThe drawings are on our site: millnorth.example/oven`),
      by('', '@patientbaker', '@patientbaker', 'Mine cracked in the first frost.😅\nCover it with straw!', comment('UgxClayComment0001')),
      by('', '@millnorth', '@millnorth', '@patientbaker Good idea, straw it is.', comment('UgxClayComment0001.9answer')),
      by('Kx3vQ2mTzA0', 'Mill North', '', oven),
      by('Nn0pS5tVwC2', 'Clay and Patience', '', 'How to dry clay slowly'),
      by('Oo1qT6uWxD3', 'Clay and Patience', '', 'Why my first oven cracked')
    ]);
  });

  test('a video that several channels made together names them on its own page, too', () => {
    open('youtube-watch.html');
    document.querySelector('ytd-channel-name').outerHTML = '<yt-attributed-string id="attributed-channel-name"><span><a role="button">Flour and Fire and Mill North</a></span></yt-attributed-string>';
    expect(read(youtube)[0]).toMatchObject({ key: 'yt:Kx3vQ2mTzA0', author: 'Flour and Fire and Mill North', authorUrl: '' });
  });

  test('a Short on its own page: its title and channel, not the words of the player', () => {
    expect(postsOf('youtube-shorts.html')).toEqual([
      by('Ab1Cd2Ef3Gh', '@flourandfire', '@flourandfire', 'Dough in 40 seconds #bread', { url: 'https://www.youtube.com/shorts/Ab1Cd2Ef3Gh' })
    ]);
  });

  test('the page of a channel: its videos do not repeat its name, and it writes posts', () => {
    const written = (id) => ({ key: `u:https://www.youtube.com/post/${id}`, url: `https://www.youtube.com/post/${id}`, image: '' });
    expect(postsOf('youtube-channel.html')).toEqual([
      by('Kx3vQ2mTzA0', 'Mill North', '@millnorth', oven),
      by('', 'Mill North', '@millnorth', 'Which oven should we build next? Tell us below.', written('UgkxMillPost0001')),
      by('', 'Mill North', '@millnorth', 'The clay has arrived. The drawings are at millnorth.example', written('UgkxMillPost0002'))
    ]);
  });

  test('the next Short is not read before the page shows it', () => {
    open('youtube-shorts.html');
    read(youtube);
    window.happyDOM.setURL('https://www.youtube.com/shorts/Zz9Yy8Xx7Ww');
    expect(read(youtube)).toEqual([]);
    document.querySelector('h1').textContent = 'Shaping a round loaf';
    document.querySelector('span > a').textContent = '@millnorth';
    expect(read(youtube)).toMatchObject([{ key: 'yt:Zz9Yy8Xx7Ww', text: 'Shaping a round loaf', author: '@millnorth' }]);
  });

  test('a video keeps its number while the address is already that of the next one', () => {
    open('youtube-watch.html');
    window.happyDOM.setURL('https://www.youtube.com/watch?v=Oo1qT6uWxD3');
    expect(read(youtube)[0]).toMatchObject({ key: 'yt:Kx3vQ2mTzA0', author: 'Mill North' });
  });
});

describe('on every page', () => {
  /** Fields as sites and their editors build them. */
  const FIELDS = [
    '<div contenteditable="true" role="textbox"><p dir="auto"><span data-lexical-text="true">DRAFT</span></p></div>',
    '<div class="ql-editor" contenteditable=""><p>DRAFT</p></div>',
    '<form><textarea>DRAFT</textarea></form>',
    '<div role="textbox" dir="auto" lang="en"><span data-text="true">DRAFT</span></div>'
  ];

  test.each(PAGES)('%s: a comment that somebody is writing below a post changes nothing', (file, site) => {
    const before = postsOf(file);
    for (const post of document.querySelectorAll(site.posts)) post.insertAdjacentHTML('beforeend', FIELDS.join(''));
    expect(read(site)).toEqual(before);
  });

  test.each(PAGES)('%s: nothing that somebody is typing is taken, wherever in a post the field is', (file, site) => {
    open(file);
    const parts = Array.from(document.querySelectorAll(site.posts), (post) => Array.from(post.querySelectorAll('div, span, p, a, h1, h3, h4'))).flat();
    parts.forEach((part, i) => part.insertAdjacentHTML('beforeend', FIELDS[i % FIELDS.length]));
    expect(JSON.stringify(read(site))).not.toContain('DRAFT');
  });

  test.each(PAGES)('%s: no button, counter or mark of the site is in the words', (file) => {
    for (const { text } of postsOf(file)) expect(text).not.toMatch(/Post by|Tweet by|\bLike\b|Repost|Follow\b|Promoted|Sponsored|Show more|See more|\bmore$|Reply|hashtag|\d views/);
  });

  test.each([['linkedin', linkedin], ['x', x], ['facebook', facebook], ['instagram', instagram], ['youtube', youtube]])('%s: a feed with posts looks full, other pages do not', (name, site) => {
    open(`${name}.html`);
    expect(site.looksFull(document)).toBe(true);
    document.documentElement.innerHTML = contentOf(`${name}-no-posts.html`);
    const templates = Array.from(document.querySelectorAll('template'));
    expect(templates.map((template) => template.dataset.page)).toEqual(expect.arrayContaining(['sign in', 'empty feed', 'profile']));
    for (const template of templates) {
      window.happyDOM.setURL(template.dataset.address);
      document.body.innerHTML = template.innerHTML;
      expect(site.looksFull(document), template.dataset.page).toBe(false);
      expect(read(site), template.dataset.page).toEqual([]);
    }
  });
});
