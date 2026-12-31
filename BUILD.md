# Building ScrollCollector

## From a fresh clone to the extension in Chrome

You need Node.js 24, from 24.2 on, or 26 and later; npm refuses every other version. The commands are used on Linux and in
WSL; on Windows, run them inside WSL.

```bash
git clone https://github.com/fauzulkc/ScrollCollector.git
cd ScrollCollector
npm ci
npm run model
npm run build
```

`npm run model` is needed once. It downloads the published language model (92 MB, one fixed version, every file checked
against its recorded sum) and packs it into `models/leaf-mt.bin`.

Then open `chrome://extensions`, switch on **Developer mode**, press **Load unpacked** and choose the folder `dist/ext`.
After another `npm run build`, press the reload button on the extension's card.

Chrome on Windows does not reliably load an extension from inside WSL. Copy `dist/ext` to a folder on a Windows drive and
choose that one.

## Every command

| Command | What it does |
|---|---|
| `npm run model` | downloads and packs the model; writes `models/leaf-mt.bin` and its description, `lib/engine/model.js`. `npm run model -- --check` only checks the file |
| `npm run engine` | compiles `lib/engine/encoder.ts`, the code that runs the model, to `lib/engine/encoder.wasm`. Only after changing it |
| `npm run build` | writes the extension to `dist/ext`; `npm run build -- dist/other` to another folder below `dist/` |
| `npm run typecheck` | checks the types of the extension, then those of the scripts |
| `npm test` | runs the unit tests |
| `npm run test:browser` | runs the browser tests on `dist/ext`, so build first. They need Chrome for Testing, once: `npx playwright install --no-shell chromium` (on a new Linux also `npx playwright install-deps chromium`). One of them needs [a build of 0.11.0](#the-update-from-0110) |
| `npm run check:pages` | opens public pages with `dist/ext` and prints what is read there. By hand, before a release |
| `npm run perf` | measures the budgets of [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for `dist/ext` and says how each was measured |
| `npm run pictures` | makes the pictures for the README and the store in `docs/images`, from invented posts |
| `npm run release:check` | says what keeps `dist/ext` from being released, if anything does; `npm run release:check -- <folder>` looks at another folder, `npm run release:check -- --undated` accepts a privacy policy without a date |
| `npm run package` | builds, checks, and writes `releases/scrollcollector-<version>.zip` for the store. Only when everything in the folder is in a commit, which it names |

One test file: `npm test -- test/scripts.test.js`, `npm run test:browser -- test/browser/start.spec.js`.

For every push and pull request, GitHub checks the types, runs both kinds of tests, builds, and checks the build
(`.github/workflows/check.yml`).

## The update from 0.11.0

One browser test starts with the real 0.11.0, puts this version into its folder and looks whether everything came over.
Build that version beside this folder, once:

```bash
git worktree add ../scrollcollector-0.11.0 v0.11.0
cd ../scrollcollector-0.11.0
npm ci --ignore-scripts
npm run build:ext -- --no-models
cd -
```

The test does not need the model of that version. `OLDER_EXTENSION=<folder> npm run test:browser` takes the build from
another place. Without a build the test is left out and says so; on GitHub, where the check builds 0.11.0 first, it fails.

## Fit, compare and measure

Which posts match, and which topic a post gets, follows from numbers that were fitted on judged examples
([eval/README.md](eval/README.md)). Fit them again after changing the model or how it reads a text (raise `READING` in
`lib/engine/engine.js` then):

```bash
node eval/matching/fit-lines.mjs
node eval/matching/fit-topics.mjs
```

They write `lib/matching/calibration.js` and `lib/matching/topic-layer.js`. With `--report` they only print what they find.

To compare with version 0.11.0, add its model to [the build beside this folder](#the-update-from-0110), once:

```bash
cd ../scrollcollector-0.11.0
npm run fetch:models
npm run build:ext
cd -
```

How well both match, on the development set:

```bash
node eval/matching/released.mjs ../scrollcollector-0.11.0 dev
node eval/matching/compare.mjs dev
```

How fast and how large both are:

```bash
npm run perf -- dist/ext ../scrollcollector-0.11.0/dist/ext
```

Measure on a computer that does nothing else. A part can run alone: `npm run perf -- save prompt`. Memory can only be
measured on Linux and in WSL.

## A release

1. `npm ci`, so that the packages are those of `package-lock.json`.
2. `npm version <version> --no-git-tag-version --allow-same-version` writes the version into `package.json` and
   `package-lock.json`, unless it is there already. The manifest takes it from there.
3. Everything in the table that checks something passes: `npm run typecheck`, `npm test`, `npm run build`,
   `npm run test:browser` with [a build of 0.11.0](#the-update-from-0110), `npm run check:pages` and `npm run perf`. When the
   panel looks different, `npm run pictures` makes its pictures again.
4. The owner approves the words of [docs/PRIVACY.md](docs/PRIVACY.md) and [docs/STORE-LISTING.md](docs/STORE-LISTING.md) and
   writes the day into the line "Last updated" of the policy. `npm run release:check` refuses one without a date.
5. Commit, push, and wait until the check on GitHub is green. Then `git tag v<version>` and `git push origin v<version>`.
6. `npm run package` builds that commit once more, checks the result, writes the file and prints its sum and the commit.
   The same commit, with the packages of `npm ci` and the same version of Node.js, always gives the same file, so the sum
   can be compared later.
7. Make the release on GitHub with that file; the README sends people there. The notes say what is new and how to update.

   ```bash
   gh release create v<version> releases/scrollcollector-<version>.zip --verify-tag --title "ScrollCollector <version>" --notes-file <file>
   ```

8. When an older release has a fault that people must know about, its page on GitHub says so in the first line, and which
   version repairs it. 0.11.0 has one: it could keep words as a post that were typed and never sent.
9. Upload the same file in the developer dashboard of the Chrome Web Store. The texts and the answers for its form are in
   [docs/STORE-LISTING.md](docs/STORE-LISTING.md). The privacy policy needs a public address.

Anything that is bundled and not ours needs a line in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) with its name, its
version and the file with its licence. `npm run release:check` names what is missing.

## Taking a release back

Whoever loads the extension from a folder puts the older version into that same folder and presses the reload button, also
when Chrome was closed meanwhile: without it 0.11.0 can show its list and collect nothing. In the store, the dashboard can
[publish the version before once more](https://developer.chrome.com/docs/webstore/rollback), under a new, higher number and
without a review.

0.11.0 then shows its own list again, as it was before the update, with its own prompts and settings: 0.12.0 leaves them
untouched for 30 days. What was collected, marked or changed since then is not there. Posts that were removed since then are
gone from the old list too, and after "Erase everything" nothing is left of it. When the 30 days are over it is deleted, and
0.11.0 begins with an empty list.

Nothing that 0.12.0 stored is lost by this; 0.11.0 does not touch it. As soon as 0.12.0 or a later version is in that
folder again, everything is there as it was. The posts that 0.11.0 has collected in between come over within a day; settings
that were changed in it do not.
