/**
 * What 0.11.0 keeps in chrome.storage.local, with invented words. test/browser/upgrade.spec.js compares the shape with
 * what the real 0.11.0 stores. Every function gives a fresh copy; `changes` replace whole fields.
 */

/** The topics of 0.11.0, in its order, and what it says about them. */
const TOPICS = {
  'Health': 'Identify posts related to health, medicine, doctors, hospitals, fitness, wellness, or nutrition.',
  'Jobs': 'Identify posts related to job postings, career opportunities, hiring, recruitment, resumes, or interviews.',
  'Politics': 'Identify posts related to government, elections, political parties, public policy, or legislation.',
  'Tech/AI': 'Identify posts related to software, technology, programming, developer tools, artificial intelligence, or machine learning.',
  'Weather': 'Identify posts related to weather forecasts, storms, climate, temperatures, sunny, rain, or snow.',
  'Ad': 'Identify advertisements, sponsored content, products for sale, or promotional codes.',
  'News': 'Identify breaking news updates, media reports, journalism, headlines, or press coverage.',
  'Entertainment': 'Identify posts related to movies, television, music, concerts, gaming, or celebrity culture.',
  'Promotion': 'Identify giveaways, special offers, discounts, brand campaigns, or sales promotions.',
  'Personal Opinion': 'Identify personal viewpoints, personal updates, opinions, thoughts, or editorial reflections.',
  'Portfolio': 'Identify project showcases, personal portfolios, designs, case studies, or displays of professional work.',
  'Product Showcase': 'Identify product launches, demonstrations, features, release highlights, or new tools.',
  'Immigration': 'Identify posts related to immigration processes, visas, passports, citizenship, or green cards.',
  'Migration': 'Identify posts related to relocation, moving to another region or country, expats, or emigration.',
  'Study': 'Identify posts related to academic studies, university, learning resources, college courses, or scholarships.',
  'International News': 'Identify news about international events, global affairs, foreign relations, or world news.',
  'Sports': 'Identify posts related to athletic sports, games, leagues, matches, players, championships, or coaches.',
  'Events': 'Identify posts related to upcoming events, conferences, webinars, meetups, festivals, or workshops.',
  'Blog': 'Identify references to blog articles, long-form posts, reading materials, or updates for written sites.',
  'Vlog': 'Identify video logs, YouTube clips, vlog updates, or video content updates.',
  'Culture': 'Identify posts related to cultural heritage, traditions, societal customs, art, or historical celebrations.',
  'NGO': 'Identify posts related to non-governmental organizations, charities, volunteering, non-profits, or donations.',
  'Policy': 'Identify posts related to policy changes, company guidelines, compliance rules, or regulatory frameworks.',
  'Release': 'Identify software releases, product versions, changelogs, updates, or patch notes.',
  'History': 'Identify posts related to historical events, ancient civilizations, timelines, archives, or heritage.'
};

const SITES = { s1: 'facebook.com', s2: 'linkedin.com', s4: 'x.com', s5: 'instagram.com', s6: 'youtube.com', s7: 'medium.com', s8: 'github.com', s9: 'news.ycombinator.com' };

/** A new id, as crypto.randomUUID() makes them. */
let ids = 0;
const newId = () => `0a1b2c3d-0000-4000-8000-${String(++ids).padStart(12, '0')}`;

/** Settings, as they are when nobody has changed anything. @param {object} [changes] */
export function configurationV3(changes) {
  return {
    trackedTags: [
      ...Object.entries(TOPICS).map(([label, prompt], i) => ({ id: `t${i + 1}`, label, isEnabled: true, prompt })),
      { id: 't_ads', label: 'Ads', isEnabled: true, isPseudo: true }
    ],
    sites: [
      { id: 's_all', domain: '*', isEnabled: false, isCustom: false },
      ...Object.entries(SITES).map(([id, domain]) => ({ id, domain, isEnabled: true, isCustom: false }))
    ],
    ignoredKeywords: [],
    ignoredTags: [],
    ignoredLinks: [],
    ignoredDomains: [],
    isTrackingPaused: false,
    trackingPausedAt: null,
    isMatchPromptEnabled: false,
    matchPromptUserDisabled: false,
    matchPrompt: '',
    matchPromptEnhanced: '',
    matchPromptExpansion: '',
    matchPromptTags: [],
    promptVersion: 0,
    ...changes
  };
}

/** A prompt the person added. @param {string} label @param {object} [changes] */
export const tagV3 = (label, changes) => ({ id: `t_${newId()}`, label, prompt: `Find posts related to ${label}.`, isEnabled: true, isLens: true, collects: true, ...changes });

/** A site the person added. @param {string} domain @param {object} [changes] */
export const siteV3 = (domain, changes) => ({ id: `s_${newId()}`, domain, isEnabled: true, isCustom: true, ...changes });

/** A collected post. @param {object} [changes] */
export function itemV3(changes) {
  const id = newId();
  const activity = `urn:li:activity:7${id.slice(-12)}000000`;
  return {
    id,
    timestamp: 1798000000000,
    sourcePlatform: 'linkedin.com',
    sourceUrl: `https://www.linkedin.com/feed/update/${activity}/`,
    postKey: `li:${activity}`,
    authorName: 'Ines Calder',
    authorUrl: 'https://www.linkedin.com/in/ines-calder/',
    canonicalAuthorName: 'Ines Calder',
    textSnippet: `Post by: Ines Calder (Ferry captain)\n\nNote ${id.slice(-3)} from the harbour: the new timetable starts on Monday.`,
    assignedTag: 'Unclassified',
    tags: [],
    isFavorite: false,
    favoritedAt: null,
    isAd: false,
    matchInfo: { engine: 'System 1 (local embeddings)' },
    decision: {
      v: 1, at: 1798000000000, provider: 'system1', path: ['system1'], tag: 'Unclassified', tagConfidence: 0.41, tags: [], pMatch: null, matchConfidence: null, collect: true, reason: null, uncertain: false, escalated: false, latencyMs: 31, lenses: {}, promptVersion: 0, specHash: '5f0c1d2e3a4b5c6d'
    },
    ...changes
  };
}

/** The same choice in the panel of 0.11.0: another topic for a post. @param {string} label */
export const byHand = (label) => ({ assignedTag: label, matchInfo: { engine: 'Manual Override', manual: true } });

/** A post as versions before 0.10 stored it. @param {object} [changes] */
export function itemV2(changes) {
  const timestamp = 1782000000000 + ++ids;
  return {
    id: `item_${timestamp}`,
    timestamp,
    sourcePlatform: 'www.linkedin.com',
    sourceUrl: 'https://www.linkedin.com/company/tidewater-bakery/posts/',
    authorName: 'Tidewater Bakery',
    authorUrl: 'https://www.linkedin.com/company/tidewater-bakery/posts/',
    canonicalAuthorName: 'Tidewater Bakery',
    textSnippet: 'Post by: Tidewater Bakery (1,204 followers)\n\nWe bake again from Tuesday.',
    assignedTag: 'Unclassified',
    tags: [],
    isFavorite: false,
    favoritedAt: null,
    isAd: false,
    matchInfo: { engine: 'Rule-based Classifier', globalMatchedPhrases: [], globalMatchedKeywords: [] },
    ...changes
  };
}

/** Everything in the storage. @param {{ configuration?: object, stack?: unknown[] }} [changes] and other keys */
export const storedV3 = (changes) => ({
  schemaVersion: 3,
  configuration: configurationV3(),
  stack: [],
  metrics: { counts: { Unclassified: 0 } },
  telemetry: { totalProcessed: 0, classifiedCount: 0, unclassifiedCount: 0, sessionStart: 1798000000000, lastProcessed: 1798000000000 },
  ...changes
});
