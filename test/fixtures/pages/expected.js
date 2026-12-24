/**
 * The posts a person finds on the pages of this folder, from top to bottom, and the address each page is served under.
 * The pages are built like those of real sites; their names and words are invented. The five large feeds are described
 * in test/pages-social.test.js.
 */

/** @param {string} url @param {string} author @param {string} authorUrl @param {string} text */
const post = (url, author, authorUrl, text) => ({ url, author, authorUrl, text });

/** A long text as it stands in the table: its beginning, its length and its end. @param {string} text */
export const abridged = (text) => (text.length > 1000 ? `${text.slice(0, 60)} … ${text.length} … ${text.slice(-60)}` : text);

const LOBSTERS_STORY = post('https://lobste.rs/s/k3v9qa/why_our_build_cache_lied', 'tessera', 'https://lobste.rs/~tessera', 'Why our build cache lied for two years');
const TOASTER = 'https://dev.to/mira_holt/i-taught-my-toaster-to-send-logs-3f1a';

/** @param {string} path   the name of a person comes first @param {string} author @param {string} text */
const onPond = (path, author, text) => post(`https://pond.example/profile/${path.replace('/', '.example/')}`, author, `https://pond.example/profile/${path.split('/')[0]}.example`, text);

/** Sites nobody has described: content/sites/everywhere.js. */
export const EVERYWHERE = [
  {
    file: 'lobsters.html',
    address: 'https://lobste.rs/',
    posts: [
      LOBSTERS_STORY,
      post('https://lobste.rs/s/m1x0pd/notes_on_tar', 'odalys', 'https://lobste.rs/~odalys', 'Notes on tar'),
      post('https://lobste.rs/s/w7r2ce/what_do_you_run_in_your_cupboard', 'brackish', 'https://lobste.rs/~brackish', 'What do you run in your cupboard?')
    ]
  },
  {
    file: 'lobsters-story.html',
    address: LOBSTERS_STORY.url,
    posts: [
      LOBSTERS_STORY,
      post('https://lobste.rs/c/aa11bb', 'odalys', 'https://lobste.rs/~odalys', 'It lied politely.\n\nOurs did the same until somebody added the compiler version to the key.'),
      post('https://lobste.rs/c/cc22dd', 'tessera', 'https://lobste.rs/~tessera', 'That was exactly the missing part, see my list of cache keys that work.'),
      post('https://lobste.rs/c/ee33ff', 'brackish', 'https://lobste.rs/~brackish', 'Lovely.')
    ]
  },
  {
    file: 'devto.html',
    address: 'https://dev.to/',
    posts: [
      post(TOASTER, 'Mira Holt', 'https://dev.to/mira_holt', 'I taught my toaster to send logs'),
      post('https://dev.to/jonas_ek/small-pull-requests-a-diary-19bb', 'Jonas Ek', 'https://dev.to/jonas_ek', 'Small pull requests: a diary')
    ]
  },
  {
    file: 'devto-article.html',
    address: TOASTER,
    posts: [
      post(TOASTER, 'Mira Holt', 'https://dev.to/mira_holt', [
        'I taught my toaster to send logs',
        'Every morning my toaster burns the second slice, and nobody in the house admits to touching the dial.',
        'The hardware',
        'A small board, a temperature probe and a probe that survives heat are enough. The board writes one line per slice.',
        'slice=2 dial=6 colour=charcoal',
        'After a week the graph was clear: the dial moves at seven, when the youngest gets up.'
      ].join('\n\n'))
    ]
  },
  {
    file: 'huggingface-blog.html',
    address: 'https://huggingface.co/blog',
    posts: [
      post('https://huggingface.co/blog/rowan-lab/quiet-weights', 'rowan-lab', '', 'Quiet weights: what a small model keeps when it is pruned'),
      post('https://huggingface.co/blog/dataset-tables', 'ines-varga', '', 'Tables that explain themselves, a new view for datasets'),
      post('https://huggingface.co/blog/sable-fox/tiny-tokenizers', 'sable-fox', '', 'Tiny tokenizers for small languages'),
      post('https://huggingface.co/blog/nil-berg/one-gpu', 'nil-berg', '', 'One GPU, five questions')
    ]
  },
  {
    file: 'wordpress-news.html',
    address: 'https://wordpress.org/news/',
    posts: [
      post('https://wordpress.org/news/2026/11/garden-theme', '', '', 'A garden of new default patterns'),
      post('https://wordpress.org/news/2026/10/ottoline', '', '', 'WordPress 8.1 “Ottoline”')
    ]
  },
  {
    file: 'news-front.html',
    address: 'https://www.northerncourier.example/',
    posts: [
      post('https://www.northerncourier.example/world/2026/nov/03/harbour-bridge-reopens-after-storm', '', '', 'Transport: Harbour bridge reopens a week after the storm\n\nLorries were the first to cross at six in the morning, with cyclists close behind them.'),
      post('https://www.northerncourier.example/world/2026/nov/03/night-shift-on-the-bridge', '', '', 'In pictures: The night shift that repaired the bridge'),
      post('https://www.northerncourier.example/business/2026/nov/03/bakers-union-agrees-new-hours', '', '', 'Work: Bakers’ union agrees to new hours'),
      post('https://www.northerncourier.example/commentisfree/2026/nov/02/let-the-ferries-run-late', 'Hanne Vik', '', 'Let the ferries run late, and sleep will follow\n\nNobody has ever thanked a timetable for the last boat home.'),
      post('https://www.northerncourier.example/commentisfree/2026/nov/01/a-defence-of-the-long-queue', 'Omar Lindgren', '', 'A defence of the long queue')
    ]
  },
  {
    file: 'headlines.html',
    address: 'https://text.harbourradio.example/',
    posts: [
      post('https://text.harbourradio.example/nx-s1-7000001', '', '', 'A town votes to keep its slowest tram'),
      post('https://text.harbourradio.example/nx-s1-7000002', '', '', 'What bees do when the clocks change'),
      post('https://text.harbourradio.example/nx-s1-7000003', '', '', 'Lighthouse keepers wanted, no experience needed')
    ]
  },
  {
    file: 'plain-article.html',
    address: 'https://text.harbourradio.example/nx-s1-7000001',
    posts: [
      post('https://text.harbourradio.example/nx-s1-7000001', 'Petra Osei', '', [
        'A town votes to keep its slowest tram',
        'Line four takes nineteen minutes for a distance that a child can walk in fifteen.',
        'On Sunday the town was asked whether it should go. Seven in ten people said that it should stay, and most of them said that they never use it.',
        '"It waits for people," said the driver, who has rung the bell since 2019.'
      ].join('\n\n'))
    ]
  },
  {
    file: 'forum-thread.html',
    address: 'https://forum.longride.example/t/42',
    posts: [
      post('https://forum.longride.example/t/42', 'wetcyclist', 'https://forum.longride.example/u/wetcyclist', 'Squeaking front brake after rain\n\nEvery time it rains the front brake sounds like a goose. I have cleaned the disc twice. Any ideas?'),
      post('https://forum.longride.example/t/42/2', 'marta_k', 'https://forum.longride.example/u/marta_k', 'Check the pads first. Mine were glazed after one long descent, and sanding them helped.'),
      post('https://forum.longride.example/t/42/3', 'gravelgus', 'https://forum.longride.example/u/gravelgus', 'Goose noises are normal below five degrees.'),
      post('https://forum.longride.example/t/42/4', 'wetcyclist', 'https://forum.longride.example/u/wetcyclist', 'It was the pads. Thank you!')
    ]
  },
  {
    file: 'forum-classic.html',
    address: 'https://board.oldradios.example/viewtopic.php?t=881',
    posts: [
      post('https://board.oldradios.example/viewtopic.php?p=5001', 'Ferrite Fred', 'https://board.oldradios.example/memberlist.php?mode=viewprofile&u=71', 'Which valve is this?\n\nFound it in a box from my uncle. Four pins, a red band, and it glows very slowly.'),
      post('https://board.oldradios.example/viewtopic.php?p=5002', 'Ilse Brandt', 'https://board.oldradios.example/memberlist.php?mode=viewprofile&u=9', 'Re: Which valve is this?\n\nA red band means a rectifier. Please do not test it with your fingers.')
    ]
  },
  {
    file: 'forum-topics.html',
    address: 'https://talk.gates.example/latest',
    posts: [
      post('https://talk.gates.example/t/welcome-to-gate-talk/1', 'Ada Quill', 'https://talk.gates.example/u/ada', 'Welcome to Gate Talk\n\nWe are glad that you are here. Please close the gate behind you.'),
      post('https://talk.gates.example/t/which-gate-is-yours/7', 'Ben Thistle', 'https://talk.gates.example/u/ben', 'Which gate is yours?'),
      post('https://talk.gates.example/t/rust-on-hinges/9', 'Cleo Marsh', 'https://talk.gates.example/u/cleo', 'Rust on hinges')
    ]
  },
  {
    file: 'forum-topic.html',
    address: 'https://talk.gates.example/t/which-gate-is-yours/7',
    posts: [
      post('https://talk.gates.example/t/which-gate-is-yours/7', 'ben', 'https://talk.gates.example/u/ben', 'Which gate is yours?\n\nMine is behind the bakery. Nobody has painted it since the bakery was a school.'),
      post('https://talk.gates.example/t/which-gate-is-yours/7/2', 'cleo', 'https://talk.gates.example/u/cleo', 'Green.'),
      post('https://talk.gates.example/t/which-gate-is-yours/7/3', 'ben', 'https://talk.gates.example/u/ben', 'A colour is not a story, but I will allow it.')
    ]
  },
  {
    file: 'forum-nodebb.html',
    address: 'https://talk.hinges.example/topic/31/which-oil-for-old-hinges',
    posts: [
      post('https://talk.hinges.example/topic/31/which-oil-for-old-hinges', 'Noor Hale', 'https://talk.hinges.example/user/noor-hale', 'Which oil for old hinges?\n\nMine are from 1920 and sound like a goose. Which oil do you use, and how often?'),
      post('https://talk.hinges.example/post/402', 'Tomas Reed', 'https://talk.hinges.example/user/tomas-reed', 'Graphite.'),
      post('https://talk.hinges.example/post/403', 'Ilse Brandt', 'https://talk.hinges.example/user/ilse-brandt', 'A drop of sewing machine oil every spring, and never on the paint.')
    ]
  },
  {
    file: 'forum-xenforo.html',
    address: 'https://club.latches.example/threads/latch-that-opens-by-itself.77/',
    posts: [
      post('https://club.latches.example/threads/latch-that-opens-by-itself.77', 'Ada Quill', 'https://club.latches.example/members/ada-quill.12/', 'Latch that opens by itself\n\nThe latch on my garden gate opens by itself whenever the wind comes from the north.\n\nWhat would you try first?'),
      post('https://club.latches.example/threads/latch-that-opens-by-itself.77#post-902', 'Tomas Reed', 'https://club.latches.example/members/tomas-reed.31/', 'A spring.'),
      post('https://club.latches.example/threads/latch-that-opens-by-itself.77#post-903', 'Ilse Brandt', 'https://club.latches.example/members/ilse-brandt.8/', 'Tomas Reed said:\nA spring.\n\nI would look at the post first. Mine leaned to the north by two fingers, and no spring has ever held that.')
    ]
  },
  {
    file: 'forum-smf.html',
    address: 'https://www.fencework.example/forum/beginners/gate-post-in-clay/25/',
    posts: [
      post('https://www.fencework.example/forum/beginners/gate-post-in-clay/msg5120', 'Hollis Grove', 'https://www.fencework.example/forum/profile/?u=417', 'Re: Gate post in clay\n\nBefore you pour anything, let the hole stand open for a night.\n\nIf there is water in it in the morning, concrete will only hold the water.'),
      post('https://www.fencework.example/forum/beginners/gate-post-in-clay/msg5123', 'marsh_wren', 'https://www.fencework.example/forum/profile/?u=95', 'Re: Gate post in clay\n\nGravel.')
    ]
  },
  {
    file: 'forum-punbb.html',
    address: 'https://bbs.creak.example/viewtopic.php?id=77',
    posts: [
      post('https://bbs.creak.example/viewtopic.php?pid=501#p501', 'noor', '', 'Ours sings one low note at sunrise, and nobody has touched it.\n\nDoes wood do that?'),
      post('https://bbs.creak.example/viewtopic.php?pid=502#p502', 'tomas', '', 'Sunrise warms one side first.'),
      post('https://bbs.creak.example/viewtopic.php?pid=503#p503', 'ilse', '', 'tomas wrote:\n\nSunrise warms one side first.\n\nAnd the hinge is steel, which moves more than the wood does.')
    ]
  },
  {
    // Every card is there twice: for narrow windows and for wide ones.
    file: 'lemmy.html',
    address: 'https://gatechatter.example/',
    posts: [
      post('https://gatechatter.example/post/6301', 'Noor Hale', 'https://gatechatter.example/u/noor', 'Old hinges, new paint'),
      post('https://gatechatter.example/post/6288', 'Tomas Reed', 'https://gatechatter.example/u/tomas@other.example', 'Who still counts the visitors by hand?')
    ]
  },
  {
    file: 'microblog.html',
    address: 'https://pond.example/profile/ada.example',
    posts: [
      onPond('ada/post/3m9', 'Ada Quill', 'The gate is open again (@cleo.example has the key). Bring biscuits and a rope.'),
      onPond('ben/post/3m7', 'Ben Thistle', 'My soup has been on the stove since Sunday. It is mostly an opinion now. #soup'),
      onPond('ada/post/3m5', 'Ada Quill', 'I disagree, but kindly.\nCleo Marsh\n@cleo.example\nNobody needs a gate that is open all year. A garden wants to be left alone in winter, and so do I.')
    ]
  },
  {
    file: 'microblog-post.html',
    address: 'https://pond.example/profile/ada.example/post/3m9',
    posts: [
      onPond('ada/post/3m9', 'Ada Quill', 'The gate is open again (@cleo.example has the key). Bring biscuits and a rope.'),
      onPond('ben/post/3ma', 'Ben Thistle', 'What is the rope for?'),
      onPond('ada/post/3mb', 'Ada Quill', 'For the biscuits.')
    ]
  },
  {
    file: 'mastodon.html',
    address: 'https://pond.example/public/local',
    posts: [
      post('https://pond.example/@ada/1178001', 'Ada Quill', 'https://pond.example/@ada', 'The gate is open again.\n\nBring biscuits: gates.example'),
      post('https://pond.example/@cleo@far.example/1178002', 'Cleo Marsh', 'https://pond.example/@cleo@far.example', 'My soup has been on the stove since Sunday. It is mostly an opinion now. #soup')
    ]
  },
  {
    file: 'section-front.html',
    address: 'https://harbourradio.example/sections/science/',
    posts: [
      post('https://harbourradio.example/2026/11/03/7000011/geese-know-the-timetable', '', '', 'Geese have learned the timetable of the ferry\n\nOnce a week they wait at the pier, and nobody knows who told them.'),
      post('https://harbourradio.example/2026/11/02/7000012/fog-has-a-smell', '', '', 'Fog has a smell, and it is not the sea'),
      post('https://harbourradio.example/2026/11/01/7000013/the-oldest-barnacle', '', '', 'The oldest barnacle moves house\n\nIt took eleven years, and it chose the same rock in the end.')
    ]
  },
  {
    file: 'magazine.html',
    address: 'https://solder.example/',
    posts: [
      post('https://solder.example/2026/11/03/a-radio-made-of-jam-jars', 'Ferrite Fred', 'https://solder.example/author/ferrite/', 'A radio made of jam jars\n\nIt receives two stations, and one of them only when it rains.'),
      post('https://solder.example/2026/11/02/the-quietest-fan', 'Ilse Brandt', 'https://solder.example/author/ilse/', 'The quietest fan is a book\n\nWave it in front of the board, and turn a page now and then.')
    ]
  },
  {
    file: 'magazine-grid.html',
    address: 'https://tidewise.example/category/science/',
    posts: [
      post('https://tidewise.example/story/a-storm-that-forgot-its-name', 'Hanne Vik', 'https://tidewise.example/contributors/hanne-vik', 'A storm that forgot its own name\n\nIt turned twice, apologised to nobody, and went back out to sea.'),
      post('https://tidewise.example/story/how-to-weigh-an-island', 'Omar Lindgren', 'https://tidewise.example/contributors/omar-lindgren', 'How to weigh an island\n\nYou need a rope, a quiet Tuesday, and somebody who does not ask why.'),
      post('https://tidewise.example/story/the-smallest-lighthouse', 'Petra Osei', '', 'The smallest lighthouse works part time')
    ]
  },
  {
    file: 'papers.html',
    address: 'https://papers.example/list/doors/recent',
    posts: [
      post('https://papers.example/abs/2611.01441', 'Ada Quill', 'https://papers.example/search/doors?searchtype=author&query=Quill', 'HingeBench: Do Gates Know When They Are Open?'),
      post('https://papers.example/abs/2611.02441', 'Cleo Marsh', 'https://papers.example/search/doors?searchtype=author&query=Marsh', 'Rust\n\nWe leave forty gates in the rain for a year and count what is left of them.'),
      post('https://papers.example/abs/2611.03441', 'Odalys Penn', 'https://papers.example/search/doors?searchtype=author&query=Penn', 'A Short History of the Latch')
    ]
  },
  {
    file: 'flat-news.html',
    address: 'https://kettleweekly.example/',
    posts: [
      post('https://kettleweekly.example/Articles/900113', '', '', '[$] A kettle that boils in silence\n\nFor a hundred years a kettle has told the house when it was done. The new one sends a letter.'),
      post('https://kettleweekly.example/Articles/900107', '', '', 'Handles, and who is allowed to name them\n\nThe committee has met four times. It agreed on the word “handle” and on the date of the next meeting.')
    ]
  },
  {
    file: 'link-journal.html',
    address: 'https://quayside.example/',
    posts: [
      post('https://quayside.example/2026/11/the_bell_and_the_app', '', '', [
        'The Bell and the App',
        'The ferry company has replaced the bell with an app. The app cannot be heard from the bakery.',
        'I counted the people who ran for the boat this week. There were none, because nobody knew that it was leaving.'
      ].join('\n\n')),
      post('https://quayside.example/linked/2026/11/03/funnels', '', '', [
        'The colours of ferry funnels',
        'A long and careful list of paint, sorted by company and by salt damage.',
        'My favourite is the green that three companies claim to have invented.'
      ].join('\n\n')),
      post('https://quayside.example/linked/2026/11/01/whales', '', '', 'Whales sing in another key this year\n\nNobody has asked them why, which would be the obvious first step.')
    ]
  },
  {
    file: 'blog-with-comments.html',
    address: 'https://garden.example/2026/11/the-gate-opens-again/',
    posts: [
      post('https://garden.example/2026/11/the-gate-opens-again', 'Ada Quill', 'https://garden.example/author/ada/', [
        'The gate opens again',
        'By the end of October nobody believed that the gate would open this year.',
        'Then the smith came, looked at the hinge for a long time, and asked for butter.'
      ].join('\n\n'))
    ]
  },
  {
    file: 'blog-article.html',
    address: 'https://kettleandoak.example/2026/11/bread-in-a-cold-kitchen',
    posts: [
      post('https://kettleandoak.example/2026/11/bread-in-a-cold-kitchen', 'Noor Haddad', 'https://kettleandoak.example/authors/noor', [
        'Bread in a cold kitchen',
        'Dough does not need a warm room, it needs time, and a cold room has plenty of it.',
        'Leave it on the worst shelf of the house and look at it again after breakfast.'
      ].join('\n\n'))
    ]
  },
  {
    file: 'long-article.html',
    address: 'https://slowmaps.example/essays/the-timetable-on-the-wall',
    posts: [
      post('https://slowmaps.example/essays/the-timetable-on-the-wall', 'Runa Solberg', '', 'The timetable on the wall\n\nThe timetable on the wall of the  … 3155 … pany wanted to replace the paper, the island held a meeting.')
    ]
  },
  {
    file: 'sponsor-banner.html',
    address: 'https://marlowwrites.example/',
    posts: [
      post('https://marlowwrites.example/2026/Nov/3/paper-maps', 'Edda Marlow', '', 'Paper maps are a user interface\n\nYou can fold them, and nobody asks you to update them first. I spent a week with three of them.'),
      post('https://marlowwrites.example/2026/Nov/2/ferry-funnels', 'Edda Marlow', '', 'The colours of ferry funnels (via) A long and careful list of paint, sorted by company and by salt damage.')
    ]
  },
  {
    file: 'one-question.html',
    address: 'https://board.gardens.example/t/7',
    posts: [post('https://board.gardens.example/t/7', 'ada', 'https://board.gardens.example/u/ada', 'Who has the key?\n\nI would like to see the garden.')]
  },
  {
    file: 'one-status.html',
    address: 'https://pond.example/@ada/1001',
    posts: [post('https://pond.example/@ada/1001', 'Ada Quill', 'https://pond.example/@ada', 'The gate is open again, bring biscuits.')]
  },
  { file: 'sign-in.html', address: 'https://library.example/welcome', posts: [] },
  { file: 'account.html', address: 'https://millpond.example/overview', posts: [] },
  { file: 'compose.html', address: 'https://pigeonmail.example/', posts: [] }
];

/** A discussion on Flarum. Its page gives no address of a post, so they are told apart by their words. */
export const FLARUM = {
  file: 'forum-flarum.html',
  address: 'https://gardengates.example/d/52-a-key-for-every-gate',
  posts: [
    post('https://gardengates.example/d/52-a-key-for-every-gate', 'noor', 'https://gardengates.example/u/noor', 'We have forty gates and one box of keys, and no key says where it belongs.\n\nHow do you mark yours?'),
    post('https://gardengates.example/d/52-a-key-for-every-gate', 'tomas', 'https://gardengates.example/u/tomas', 'With nail polish.'),
    post('https://gardengates.example/d/52-a-key-for-every-gate', 'ilse', 'https://gardengates.example/u/ilse', 'noor A number on the key and the same number on the post of the gate. The book that says which is which hangs in the shed.')
  ]
};

/** @param {number} item @param {string} author @param {string} text */
const onHackerNews = (item, author, text) => post(`https://news.ycombinator.com/item?id=${item}`, author, author && `https://news.ycombinator.com/user?id=${author}`, text);

export const HACKER_NEWS = [
  {
    file: 'hacker-news.html',
    address: 'https://news.ycombinator.com/',
    posts: [
      onHackerNews(60000001, 'saltmarsh', 'Show HN: A clock that runs on the tide'),
      onHackerNews(60000002, 'quillwort', 'Ask HN: Who still writes letters?'),
      onHackerNews(60000003, '', 'Harbour Bots (YC W24) is hiring a welder who likes Rust')
    ]
  },
  {
    file: 'hacker-news-item.html',
    address: 'https://news.ycombinator.com/item?id=60000002',
    posts: [
      onHackerNews(60000002, 'quillwort', 'Ask HN: Who still writes letters?\n\nI found a box of envelopes and had nobody to ask.\n\nDo you have a routine, or only good intentions?'),
      onHackerNews(60000011, 'postbox', 'One every Sunday, to my aunt.\n\nShe answers on the back of whatever I sent.'),
      onHackerNews(60000012, 'quillwort', 'That is the best filing system I have heard of.')
    ]
  },
  {
    file: 'hacker-news-comments.html',
    address: 'https://news.ycombinator.com/newcomments',
    posts: [onHackerNews(60000021, 'gannet', 'What does it do at slack water?')]
  }
];

/** @param {string} path @param {string} author @param {string} text */
const onGitHub = (path, author, text) => post(`https://github.com/${path}`, author, `https://github.com/${author}`, text);
const TIDE_TABLES = onGitHub('moonpull/tide-tables', 'moonpull', 'moonpull/tide-tables\n\nPredicts the tide for places without a pier');

export const GITHUB = [
  {
    file: 'github-trending.html',
    address: 'https://github.com/trending',
    posts: [
      onGitHub('tidewright/kelp', 'tidewright', 'tidewright/kelp\n\nA slow and careful sync tool for boats with bad reception'),
      onGitHub('ochre/margin-notes', 'ochre', 'ochre/margin-notes')
    ]
  },
  {
    file: 'github-topic.html',
    address: 'https://github.com/topics/sailing',
    posts: [
      onGitHub('ruddernote/helm-log', 'ruddernote', 'ruddernote/helm-log\n\nWrites down where the boat was, and who was at the helm.'),
      onGitHub('knotworks/bowline', 'knotworks', 'knotworks/bowline\n\nChecks whether your ropes, and your promises, will hold.')
    ]
  },
  {
    file: 'github-search.html',
    address: 'https://github.com/search?q=tide',
    posts: [
      TIDE_TABLES,
      onGitHub('moonpull/tide-tables/issues/18', 'larkspur-dev', 'High tide is one hour late in October\n\nSince the clocks changed every table is wrong by exactly one hour.'),
      onGitHub('moonpull/tide-tables/issues/19', 'petrel', 'Add the tide of my village'),
      onGitHub('moonpull/tide-tables/discussions/24', 'moonpull', 'Which harbour do you miss?\n\nName one harbour that has no tide table yet.')
    ]
  },
  {
    file: 'github-issues.html',
    address: 'https://github.com/moonpull/tide-tables/issues',
    posts: [onGitHub('moonpull/tide-tables/issues/18', 'larkspur-dev', 'High tide is one hour late in October')]
  },
  {
    file: 'github-issue.html',
    address: 'https://github.com/moonpull/tide-tables/issues/18',
    posts: [onGitHub('moonpull/tide-tables/issues/18', 'larkspur-dev', 'High tide is one hour late in October\n\nSince the clocks changed every table is wrong by exactly one hour.\n\nwrong: Port Eller\nright: everywhere without summer time')]
  },
  {
    file: 'github-pull.html',
    address: 'https://github.com/moonpull/tide-tables/pull/21',
    posts: [onGitHub('moonpull/tide-tables/pull/21', 'petrel', 'Round neap tides up, never down\n\nA boat that waits ten minutes too long is late. One that leaves ten minutes too early is aground.')]
  },
  {
    file: 'github-discussion.html',
    address: 'https://github.com/moonpull/tide-tables/discussions/24',
    posts: [onGitHub('moonpull/tide-tables/discussions/24', 'moonpull', 'Which harbour do you miss?\n\nName one harbour that has no table yet. I will measure the first three myself.')]
  },
  {
    file: 'github-release.html',
    address: 'https://github.com/moonpull/tide-tables/releases/tag/v2.1.0',
    posts: [onGitHub('moonpull/tide-tables/releases/tag/v2.1.0', 'moonpull', 'moonpull/tide-tables 2.1.0: neap tides\n\nWhat\'s changed\n\nNeap tides are no longer rounded\nThe table can be printed on one page')]
  },
  {
    file: 'github-releases.html',
    address: 'https://github.com/moonpull/tide-tables/releases',
    posts: [
      onGitHub('moonpull/tide-tables/releases/tag/v2.1.0', 'moonpull', 'moonpull/tide-tables 2.1.0: neap tides\n\nWhat\'s changed\n\nNeap tides are no longer rounded\nThe table can be printed on one page'),
      onGitHub('moonpull/tide-tables/releases/tag/v2.0.0', 'moonpull', 'moonpull/tide-tables 2.0.0\n\nA new prediction for shallow bays.')
    ]
  },
  { file: 'github-repository.html', address: TIDE_TABLES.url, posts: [TIDE_TABLES] }
];

const IRONING = 'https://medium.com/@ines.varga/the-year-i-stopped-ironing-0a1b2c3d4e5f';

export const MEDIUM = [
  {
    file: 'medium.html',
    address: 'https://medium.com/',
    posts: [
      post(IRONING, 'Ines Varga', 'https://medium.com/@ines.varga', 'The year I stopped ironing\n\nAnd what my shirts taught me about meetings'),
      post('https://medium.com/slow-software/a-queue-is-a-promise-1b2c3d4e5f60', 'Tobi Ade', 'https://medium.com/@tobi.ade', 'A queue is a promise\n\nNotes from a year of keeping them short')
    ]
  },
  {
    file: 'medium-story.html',
    address: IRONING,
    posts: [
      post(IRONING, 'Ines Varga', 'https://medium.com/@ines.varga', [
        'The year I stopped ironing',
        'And what my shirts taught me about meetings',
        'In January I put the iron in the cellar and waited for somebody to notice.',
        'By March I had given twelve talks in soft shirts. One person asked about the slides.',
        'Creases are a private matter.'
      ].join('\n\n')),
      post('https://medium.com/@ines.varga/soup-in-a-hotel-room-2c3d4e5f6a7b', 'Ines Varga', 'https://medium.com/@ines.varga', 'Soup in a hotel room\n\nOne kettle and no excuses')
    ]
  },
  {
    file: 'medium-plain-story.html',
    address: 'https://medium.com/@ana.ruiz/keeping-bees-on-a-balcony-3d4e5f6a7b8c',
    posts: [
      post('https://medium.com/@ana.ruiz/keeping-bees-on-a-balcony-3d4e5f6a7b8c', 'Ana Ruiz', 'https://medium.com/@ana.ruiz', [
        'Keeping bees on a balcony',
        'The neighbours were told in a letter, with a jar of honey on top of it.',
        'Two of them wrote back, and one asked for a second jar.'
      ].join('\n\n'))
    ]
  }
];
