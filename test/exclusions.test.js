/** Words with which people try to keep something out of what a prompt finds, and phrases that only sound like it. */
import { describe, expect, it } from 'vitest';
import { exclusionIn } from '../panel/prompts/exclusions.js';

describe('an exclusion in a prompt', () => {
  it.each([
    ['but not', 'remote jobs but not in sales'],
    ['but not', 'news about visas and immigration rules, but not adverts of visa agencies'],
    ['but not', 'Trains,\nBUT  NOT model trains'],
    ['but not', 'Football but not the Super League'],
    ['but no', 'books but no romance'],
    ['but no', 'US politics but no Trump'],
    ['and not', 'full time jobs and not internships'],
    ['not about', 'travel stories, not about hotels'],
    ['not about', 'stories not about celebrities'],
    ['not about', 'posts that are not about politics'],
    ['not from', 'climate news not from newspapers'],
    ['not in', 'jobs NOT in sales'],
    ['not', 'match analysis, not scores'],
    ['not', 'jazz (not smooth jazz)'],
    ['no', 'photography tips, no gear reviews'],
    ['and no', 'jobs in Berlin and no agencies'],
    ['except', 'all sports except football'],
    ['except', 'everything about Berlin, except for clubs'],
    ['except', 'cars except 2-seaters'],
    ['except', 'recipes except: desserts'],
    ['exclude', 'startup news, exclude crypto'],
    ['excluding', 'startup news excluding crypto'],
    ['without', 'recipes without meat'],
    ['without', 'Without meat'],
    ['other than', 'anything other than politics']
  ])('is found: “%s” in “%s”', (words, prompt) => {
    expect(exclusionIn(prompt, false)).toBe(words);
  });

  it.each([
    'Remote design jobs. No agencies.', 'remote jobs. no agencies', 'Remote jobs! No agencies', 'Remote jobs? No agencies', 'remote jobs... no agencies', 'remote jobs; no agencies', 'remote jobs: no agencies',
    'remote jobs - no agencies', 'remote jobs – no agencies', 'remote jobs / no agencies', 'remote jobs | no agencies', 'remote jobs [no agencies]', 'Remote jobs\nNo agencies', 'remote jobs\nno agencies',
    'remote jobs NO agencies', 'Remote jobs No agencies', 'Smart watches. No Apple.', 'local news, no Trump'
  ])('is a “no” with which something new begins: %j', (prompt) => {
    expect(exclusionIn(prompt, false)).toBe('no');
  });

  it.each(['Board games. Not Monopoly.', 'board games - not card games', 'board games\nnot card games'])('is a “not” with which something new begins: %j', (prompt) => {
    expect(exclusionIn(prompt, false)).toBe('not');
  });

  it.each(['No politics', 'no ads please', 'NO spoilers', 'no politics or religion', 'no politics, no sports', 'No politics posts', 'No crypto stuff please'])('is a whole prompt: %s', (prompt) => {
    expect(exclusionIn(prompt, false)).toBe('no');
  });

  it.each(['remote jobs no agencies', 'remote jobs no agencies please', 'jazz no vocals, no covers'])('is a small “no” between two words, in English: %s', (prompt) => {
    expect(exclusionIn(prompt, true)).toBe('no');
  });

  it.each(['restaurantes no Porto', 'Segurança no trabalho', 'futebol no brasil', 'gente que no lee'])('is not that “no” in other languages, where it is another word: %s', (prompt) => {
    expect(exclusionIn(prompt, false)).toBe('');
  });

  it.each([
    'remote jobs for designers', '',
    // part of another word, or of a word with hyphens
    'not-for-profit jobs', 'jobs and not-for-profit work', 'no-code tools', 'no-bake cakes', 'exceptional teachers', 'exceptions in Java', 'casino news', 'Notes about gardens', 'yes/no questions',
    // more than, not less
    'football, not just scores', 'recipes, not only for vegans', 'last but not least', 'but not only for beginners', 'Hot chocolate, not too sweet',
    // names
    'Without You', 'Doctors Without Borders', "No Man's Sky", 'No Country for Old Men', 'No Time To Die', 'Everything But Not You', 'Bond film Dr. No', 'No Doubt', 'Blink-182, No Doubt, Green Day', 'Radiohead - No Surprises', 'Spider-Man No Way Home',
    // “no” and “without” that belong to what is looked for
    'nothing but jazz', 'gluten free', 'no code tools', 'jobs without experience', 'no equipment workouts', 'home no equipment workouts', 'easy no cook dinners', 'no bake desserts', 'No 1 hits', 'Mambo No. 5', 'Chanel No 5', 'platform no 9',
    'apps with no ads', 'start a business with no money', 'countries that have no army', 'there is no planet B', 'people no one talks about', 'songs that are no longer played', 'renting without a credit check',
    'how to say no', 'how to say no politely', 'yes or no questions', 'yes and no answers', 'a big no no', 'to be or not to be', 'why my bread does not rise', 'things not to do in Paris', 'say no to plastic', 'tools you can use without coding', 'gone but not forgotten'
  ])('is not seen in “%s”', (prompt) => {
    expect(exclusionIn(prompt, true)).toBe('');
  });

  it('is looked for in a moment, however long the prompt', () => {
    const begun = performance.now();
    for (const piece of ['no ', ' ', 'no no ', 'a, ', 'and ', 'A']) exclusionIn(piece.repeat(1000 / piece.length), true);
    expect(performance.now() - begun).toBeLessThan(200);
  });
});
