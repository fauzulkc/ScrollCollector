# Third-party notices

ScrollCollector's own code is offered under the PolyForm Noncommercial License 1.0.0 (see [LICENSE](LICENSE)).
The parts below keep their own licences. Licence texts are in [third_party/licenses/](third_party/licenses/) and ship
inside the extension under `licenses/`. Each licence was read from the part's own package file, licence file or model
card, not assumed.

## In the extension

| Part | Version | Licence | Source | Licence text |
|---|---|---|---|---|
| Preact, bundled into `panel.js` | 11.3.0 | MIT (Copyright (c) 2015-present Jason Miller) | https://github.com/preactjs/preact | `preact-MIT.txt` |
| mdbr-leaf-mt, the language model, by MongoDB; packed with 8-bit weights as `models/leaf-mt.bin` by `scripts/pack-model.mjs` | Hugging Face revision 1ed41b22ce166d66c24f88ebfc340e1f03adb20f | Apache-2.0 (model card) | https://huggingface.co/MongoDB/mdbr-leaf-mt | `Apache-2.0.txt` |

`models/leaf-mt.bin` is a changed form of the original: weights rounded to 8 bits, the output projection reduced to the
384 numbers that are used, the vocabulary stored beside them. The program that runs it, `lib/engine/encoder.wasm`, is
ScrollCollector's own code.

## Go modules vendored for the installer (`vendor/`, not part of the extension)

Versions are from `vendor/modules.txt`; each licence was read from the module's file in `vendor/`.

| Module | Version | Licence | Licence file |
|---|---|---|---|
| github.com/getlantern/context | v0.0.0-20190109183933-c447772a6520 | Apache-2.0 | vendor/github.com/getlantern/context/LICENSE |
| github.com/getlantern/errors | v0.0.0-20190325191628-abdb3e3e36f7 | Apache-2.0 | vendor/github.com/getlantern/errors/LICENSE |
| github.com/getlantern/golog | v0.0.0-20190830074920-4ef2e798c2d7 | Apache-2.0 | vendor/github.com/getlantern/golog/LICENSE |
| github.com/getlantern/hex | v0.0.0-20190417191902-c6586a6fe0b7 | BSD-3-Clause (Copyright The Go Authors; Brave New Software Project, Inc.) | vendor/github.com/getlantern/hex/LICENSE |
| github.com/getlantern/hidden | v0.0.0-20190325191715-f02dbb02be55 | Apache-2.0 | vendor/github.com/getlantern/hidden/LICENSE |
| github.com/getlantern/ops | v0.0.0-20190325191751-d70cb0d6f85f | Apache-2.0 | vendor/github.com/getlantern/ops/LICENSE |
| github.com/getlantern/systray | v1.2.2 | Apache-2.0 | vendor/github.com/getlantern/systray/LICENSE |
| github.com/go-ole/go-ole | v1.3.0 | MIT | vendor/github.com/go-ole/go-ole/LICENSE |
| github.com/go-stack/stack | v1.8.0 | MIT | vendor/github.com/go-stack/stack/LICENSE.md |
| github.com/jchv/go-webview2 | v0.0.0-20260205173254-56598839c808 | MIT | vendor/github.com/jchv/go-webview2/LICENSE |
| github.com/jchv/go-winloader | v0.0.0-20250406163304-c1995be93bd1 | ISC | vendor/github.com/jchv/go-winloader/LICENSE.md |
| github.com/oxtoacart/bpool | v0.0.0-20190530202638-03653db5a59c | Apache-2.0 | vendor/github.com/oxtoacart/bpool/LICENSE |
| golang.org/x/sys | v0.1.0 | BSD-3-Clause (Copyright The Go Authors) | vendor/golang.org/x/sys/LICENSE |

Packages that are only used to build and test (npm `devDependencies`) are not shipped and are not listed.
