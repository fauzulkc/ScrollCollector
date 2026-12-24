/** What the panel says about the people who wrote the posts. Pure. */

/** A letter of a script that runs from right to left. */
const RUNS_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

/** A name inside a sentence. One that runs the other way must not turn around what stands beside it. @param {string} name */
export const insideSentence = (name) => (RUNS_LEFT.test(name) ? `\u2068${name}\u2069` : name);
