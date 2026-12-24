import { describe, expect, it } from 'vitest';
import { subjectOf } from '../lib/engine/subject.js';

describe('what a prompt is about', () => {
  it.each([
    ['Find posts related to Cooking.', 'Cooking'],
    ['find me posts about remote work', 'remote work'],
    ['Can you please find me the latest posts about AI?', 'AI'],
    ['show me all articles on heat pumps', 'heat pumps'],
    ['anything about school funding, budgets getting cut', 'school funding, budgets getting cut'],
    ['I’m really interested in urban gardening!', 'urban gardening'],
    ['I want to see more knitting patterns', 'knitting patterns'],
    ['I love long train rides', 'long train rides'],
    ['collect AI tools that help with coding', 'AI tools that help with coding'],
    ['Cooking posts', 'Cooking'],
    ['recipes, baking, etc.', 'recipes, baking'],
    ['🔥 hot takes 🔥', 'hot takes'],
    ['• rust jobs', 'rust jobs'],
    ['2. rust jobs', 'rust jobs'],
    ['ﬁnance and 𝗯𝗮𝗻𝗸𝘀', 'finance and banks'],
    ['# rust jobs', 'rust jobs'],
    ['#buildinpublic', 'buildinpublic'],
    ['posts about #RemoteWork and #JavaScript', 'RemoteWork and JavaScript']
  ])('%j is about %j', (prompt, subject) => {
    expect(subjectOf(prompt)).toBe(subject);
  });

  it('is asked for sentence by sentence and line by line', () => {
    expect(subjectOf('find me restaurant and 5 star quality food posts. I am fascinated by michelin star cooking')).toBe('restaurant and 5 star quality food, michelin star cooking');
    expect(subjectOf('- posts about rust\n- posts about go\n\n- zig')).toBe('rust, go, zig');
  });

  it.each([
    'show jumping', 'Get rich slowly', 'collecting stamps', 'content marketing', 'AI generated content', 'things to do in London', 'news on mortgage rates in Canada', 'posts where people share their salary',
    'I, Robot', 'i am legend', 'U.S. politics', 'Dr. Who fans', '.NET', 'C++', 'C#', 'Node.js', '#1 bestsellers', '100% remote', 'posts', 'বাগানে সবজি চাষের খবর'
  ])('%j is a subject as it stands', (prompt) => {
    expect(subjectOf(prompt)).toBe(prompt);
  });

  it('is the prompt itself when nothing else is in it', () => {
    for (const prompt of ['', '🍕', '...', '- - -']) expect(subjectOf(prompt), prompt).toBe(prompt);
  });
});
