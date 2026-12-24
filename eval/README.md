# How matching is fitted and judged

Nothing in this folder is part of the extension, and the product never quotes a number from it.

| | |
|---|---|
| `sets/` | invented posts and prompts, and what readers said about each pair: `dev` and `exam` ([sets/README.md](sets/README.md) says who wrote and labelled them) |
| `matching/` | reads the sets with the engine the extension ships, fits, and compares with version 0.11.0 |
| `reports/` | the measurements of the models up to version 0.11.0 |

The commands are in [BUILD.md](../BUILD.md).

## The rule for the exam

`dev` is there to be used: look at it, choose on it, fit on it, as often as you like. A number from `dev` therefore flatters
whatever was chosen on it. `exam` is there to find out whether it holds for prompts and posts nobody has chosen on, and it
can do that only once for each candidate:

1. Commit the candidate first: the model, the engine, the lines and the topic layer. Commit with it the rule by which it
   will be adopted.
2. Check the files of the set against `sets/exam/SHA256.json`, which was written before anything was scored on them. If one
   differs, the exam does not count.
3. Score the candidate once, with the commands of BUILD.md and `exam` in the place of `dev`, and write down everything that
   is printed, whatever it is.
4. Change nothing because of what the exam showed. Another candidate is another commit with a run of its own; a candidate
   that was improved with the help of the exam needs a new set.

The run that adopted the present model is recorded in [ENG-4](../docs/team/engineering-goals.md).

## What counts as right

Every prompt is compared with every post of its set, so most pairs have nothing to do with each other, as in a real feed.
A pair was labelled by the author of the post and once more by a reader who did not see that label; both were language
models. Where they differ, the pair is left out. A pair nobody labelled counts as "not wanted". Because a system may be right
about such a pair, two readers also judged the strongest posts of every system that was compared, without knowing which
system had proposed them (`matching/pool.mjs`).

## How the lines were fitted

The model gives a similarity between a prompt and a post. `matching/fit-lines.mjs` finds two of them on `dev`: at least half
of the posts above the upper one are wanted, and four of five wanted posts are above the lower one. The curve in
`lib/matching/calibration.js` turns the upper one into strength 50, where a match begins, and the lower one into 25, where a
possible match begins. The settings for fewer or more matches are other places on the same curve (`LINES` in
`lib/matching/matching.js`). Only prompts in English and posts in languages the model knows were used.

To see whether the lines hold for prompts they were not made from, the script also finds them six times without a sixth of
the prompts and counts on that sixth.

## How the topics were fitted

`matching/fit-topics.mjs` learns, for each topic and for "none of these", which numbers of a post's vector speak for it: a
multinomial logistic regression on the vectors the extension stores. Both readers named a topic for each post; where they
differ, each counts half. The result, `lib/matching/topic-layer.js`, is one multiplication per topic. The script first says
how often a reader accepts the topic of a post that was left out of the fit, in five rounds.
