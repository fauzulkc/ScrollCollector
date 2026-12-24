# Building ScrollCollector

## From a fresh clone to the extension in Chrome

You need Node.js 24.2 or later. The commands are used on Linux and in WSL; on Windows, run them inside WSL.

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
| `npm run test:browser` | runs the browser tests on `dist/ext`, so build first. They need Chrome for Testing, once: `npx playwright install --no-shell chromium` (on a new Linux also `npx playwright install-deps chromium`) |
| `npm run check:pages` | opens public pages with `dist/ext` and prints what is read there. By hand, before a release |
| `npm run perf` | measures the budgets of [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for `dist/ext` and says how each was measured |
| `npm run pictures` | makes the pictures for the README and the store in `docs/images`, from invented posts |
| `npm run release:check` | says what keeps `dist/ext` from being released, if anything does; `npm run release:check -- <folder>` looks at another folder |
| `npm run package` | builds, checks, and writes `releases/scrollcollector-<version>.zip` for the store |

One test file: `npm test -- test/scripts.test.js`, `npm run test:browser -- test/browser/start.spec.js`.

For every push and pull request, GitHub checks the types, runs both kinds of tests, builds, and checks the build
(`.github/workflows/check.yml`).

## Fit, compare and measure

Which posts match, and which topic a post gets, follows from numbers that were fitted on judged examples
([eval/README.md](eval/README.md)). Fit them again after changing the model or how it reads a text. What was read before is
kept, so delete it first:

```bash
rm -rf .cache/readings
node eval/matching/fit-lines.mjs
node eval/matching/fit-topics.mjs
```

They write `lib/matching/calibration.js` and `lib/matching/topic-layer.js`. With `--report` they only print what they find.

To compare with version 0.11.0, put it beside this folder, once:

```bash
git worktree add ../scrollcollector-0.11.0 v0.11.0
cd ../scrollcollector-0.11.0
npm ci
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

1. `npm version <version> --no-git-tag-version` writes the version into `package.json` and `package-lock.json`. The manifest
   takes it from there.
2. Everything in the table that checks something passes: `npm run typecheck`, `npm test`, `npm run build`,
   `npm run test:browser`, `npm run check:pages` and `npm run perf`.
3. Commit, and tag the commit `v<version>`.
4. `npm run package` builds that commit once more, checks the result and writes the file for the store. The same commit
   and the same version of Node.js always give the same file, so the sum it prints can be compared later.
5. Upload the file in the developer dashboard of the Chrome Web Store. The texts for the store are in
   [docs/STORE-LISTING.md](docs/STORE-LISTING.md).

Anything that is bundled and not ours needs a line in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) with its name, its
version and the file with its licence. `npm run release:check` names what is missing.
