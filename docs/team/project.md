# The project: facts every seat relies on

**The only home of these facts.** The seat pages in this folder link here and do not repeat them. Kept by the 🧭 CEO
seat; whoever finds a line that is no longer true fixes it in the same commit. Anything that changes with a commit
(version, branch, test counts, sizes) is not written here: the command that prints it is.

## What it is
ScrollCollector is a Chrome extension (Manifest V3). People write what they are looking for; posts they scroll past that
match are collected in Chrome's side panel. A small model inside the extension decides, on the device. How it works is in
[ARCHITECTURE.md](../ARCHITECTURE.md), the contract every module is built against; how to build, test, measure and
release it is in [BUILD.md](../../BUILD.md).

## Where it is
- Repository: `github.com/fauzulkc/ScrollCollector`, public, source-available (DEC-11). The owner: Fauzul (GitHub
  `fauzulkc`).
- Working copy: WSL distro `Ubuntu-26.04`, `/home/fauzul/code/ScrollCollector`
  (Windows: `\\wsl.localhost\Ubuntu-26.04\home\fauzul\code\ScrollCollector`). Open sessions there, or the seat skills and
  workers are missing.
- State of branches, tags and releases: `git fetch && git status -sb && git tag --sort=-creatordate | head -3`,
  `gh release list`.

## Running things
- git, npm and node only inside WSL. From Windows: write a script file and run
  `MSYS_NO_PATHCONV=1 wsl.exe -d Ubuntu-26.04 -- bash /mnt/c/<path to the script>`. Inline `bash -c` breaks on quotes.
- Node is not on the path of a script: start it with
  `export PATH="$HOME/.local/share/fnm/node-versions/v24.14.0/installation/bin:$PATH"`.
- All commands are in the table in [BUILD.md](../../BUILD.md). `.github/workflows/check.yml` runs the same checks on
  GitHub. Green means: those checks ran at that commit, and you name it.

## What proves what
| Where | What it proves | What it cannot prove |
|---|---|---|
| `npm test` (Vitest, Node) | rules, storage, the worker with a fake browser and a fake model | layout, Chrome, the real model |
| `npm run test:browser` (Chrome for Testing, the built extension) | the worker, the real packed model, the panel, reading copies of pages | that a site still looks like the copy |
| `node scripts/check-pages.mjs` | public pages as they are today | LinkedIn, X, Facebook, Instagram: they need an account |
| `npm run perf` | the budgets of ARCHITECTURE section 2 | anything on a busy machine |
| the owner's Chrome | signed-in feeds, Chrome's built-in model, real keys (the owner types them) | |

## Data
- `eval/sets/dev`: for developing and fitting. `eval/sets/exam`: scored once per candidate that was frozen in a commit
  before; never read, never tuned on. The rules are in `eval/README.md`.
- `eval/golden/*.private.*` in the main working copy are the owner's own posts, ignored by git: never quote, send, copy or
  commit them.
- `D:\code\ScrollCollector-*` are the owner's copies: never delete one.

## Traps every seat has paid for
- **Sites change their pages.** A copy of a page in `test/fixtures/` proves only the copy. The panel says when a site
  stops yielding posts; the live site decides.
- **A verdict that is stored goes stale.** 0.11.0 stored matches and needed jobs to repair them; one of those jobs broke
  them. Store facts, compute the rest (DEC-12).
- **Peers commit while you test.** Pin a long check to a commit in a detached worktree and say which one it was.
- **Windows git** shows false changes of file modes and its credential helper hangs. Use git in WSL.
- **Chrome loads an extension from `\\wsl.localhost` unreliably.** Load a copy from a Windows folder.
- **Google Chrome ignores `--load-extension`.** Automated checks use Chrome for Testing. Installing another Playwright
  version may delete the browser an older project uses; set `PLAYWRIGHT_SKIP_BROWSER_GC=1`.
- **Tools on Windows can turn a file into CRLF.** `grep -c $'\r' <file>` must print 0 before you commit.
- **Time stamps are read from the clock** (`date "+%Y-%m-%d %H:%M %z"`) in the script that writes them, never estimated.
- **Measure, do not infer.** A sentence in a document is a hypothesis until the command behind it has run again.
