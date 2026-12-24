# Prompt-matching sets (written 2026-12-24)

Invented posts and prompts for choosing and checking the on-device model that decides whether a post matches a
prompt the user typed. No real post, person or account is in here.

| Set | Prompts | Posts | Labelled pairs | Languages | Use |
|---|---|---|---|---|---|
| `dev/` | 72 | 1,270 | 5,470 (559 yes) | en, fr, bn, es, de, pt | choosing, fitting and calibrating; look at it freely |
| `exam/` | 46 | 785 | 3,485 (363 yes) | en, fr, bn, es, de | **frozen**: scored once, by the final candidate and the released baseline |

- **Written by** 26 authors (language models, one persona and topic area each; `dev` and `exam` by different models with
  different topics), then **labelled again blind** by a second reader of the other model. Same label from both: that
  label. Different: `borderline`, excluded. Agreement on twice-read pairs: `dev` 0.934 (kappa 0.888), `exam` 0.952
  (kappa 0.919).
- `posts.jsonl` also carries one built-in topic per post (`topic`, `topicAlsoOk`, and the second reader's `topicReader`).
- A pair without a row (a prompt against a post written for another set) is presumed `no` until a pooled judgement says
  otherwise: see the protocol in `docs/team/engineering-goals.md`, ENG-4.
- `exam/SHA256.json` was written before any model was scored on the set. Re-hash before reading; a mismatch voids the run.
