/**
 * The model this build ships. Written by scripts/pack-model.mjs; do not edit by hand.
 */
export const MODEL = Object.freeze({
  "name": "LEAF multi-task",
  "repository": "MongoDB/mdbr-leaf-mt",
  "revision": "1ed41b22ce166d66c24f88ebfc340e1f03adb20f",
  "license": "Apache-2.0",
  "file": "models/leaf-mt.bin",
  "bytes": 24091091,
  "sha256": "3a0bb39cbe8e54465492bd0136659591d505323d28db43808bd4e610282725c6",
  "dimensions": 384,
  "innerSize": 1536,
  "layers": 6,
  "maximumTokens": 256,
  "promptPrefix": "Represent this sentence for searching relevant passages: ",
  "vocabularyAt": 23859584,
  "vocabularyBytes": 231507,
  "sourceFiles": {
    "config.json": "258407cfa27c7e1e502a9c312abebb4f5241bf226972ffc366287f370a3567f1",
    "vocab.txt": "07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3",
    "model.safetensors": "08a4fce05c16baee8b6ca143d1ae11535ababb05412f506e7a89a8b56916a6a5",
    "2_Dense/model.safetensors": "dfe95933b75110ca0c1650dc0a78f06d0a05a028892ac74ffc5aa3644283f16f"
  }
});
