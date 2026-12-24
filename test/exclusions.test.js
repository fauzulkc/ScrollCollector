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
    ['not from', 'climate news not from newspapers'],
    ['not in', 'jobs NOT in sales'],
    ['not', 'match analysis, not scores'],
    ['not', 'jazz (not smooth jazz)'],
    ['no', 'photography tips, no gear reviews'],
    ['no', 'remote jobs no agencies please'],
    ['with no', 'recipes with no meat'],
    ['and no', 'jobs in Berlin and no agencies'],
    ['no', 'No politics'],
    ['no', 'no ads please'],
    ['no', 'no politics or religion'],
    ['no', 'local news, no Trump'],
    ['no', 'no politics, no sports'],
    ['except', 'all sports except football'],
    ['except', 'everything about Berlin, except for clubs'],
    ['exclude', 'startup news, exclude crypto'],
    ['excluding', 'startup news excluding crypto'],
    ['without', 'recipes without meat'],
    ['without', 'Without meat'],
    ['other than', 'anything other than politics']
  ])('is found: “%s” in “%s”', (words, prompt) => {
    expect(exclusionIn(prompt)).toBe(words);
  });

  it.each([
    'remote jobs for designers',
    // part of another word, or of a word with hyphens
    'not-for-profit jobs', 'jobs and not-for-profit work', 'no-code tools', 'no-bake cakes', 'exceptional teachers', 'exceptions in Java', 'casino news', 'Notes about gardens',
    // more than, not less
    'football, not just scores', 'recipes, not only for vegans', 'last but not least', 'but not only for beginners',
    // names
    'Without You', 'Doctors Without Borders', "No Man's Sky", 'No Country for Old Men', 'No Time To Die', 'Everything But Not You', 'Bond film Dr. No', 'No Doubt',
    // "no" and "without" that belong to what is looked for
    'nothing but jazz', 'gluten free', 'no code tools', 'jobs with no experience', 'jobs without experience', 'no equipment workouts', 'no bake desserts', 'No 1 hits', 'Mambo No. 5', 'Chanel No 5', 'people no one talks about', 'songs that are no longer played',
    'how to say no', 'yes or no questions', 'to be or not to be', 'why my bread does not rise', 'things not to do in Paris', 'say no to plastic', 'tools you can use without coding',
    // “no” is “in the” in Portuguese
    'restaurantes no Porto', ''
  ])('is not seen in “%s”', (prompt) => {
    expect(exclusionIn(prompt)).toBe('');
  });
});
