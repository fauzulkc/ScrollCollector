"""
Fills in the reference numbers of tokens.json and vectors.json for the texts in them, from the published checkpoint
that lib/engine/model.js names. Needs an existing Python with sentence-transformers; the project does not.

  python test/fixtures/reference/make.py <folder of the checkpoint>

To add a text, put it into the file (a text in tokens.json with an empty list of ids) and run this again.
"""
import base64
import json
import re
import sys
import unicodedata
from pathlib import Path

import numpy
import tokenizers
import torch
from sentence_transformers import SentenceTransformer, __version__ as sentence_transformers_version
from tokenizers import Tokenizer

HERE = Path(__file__).parent
ROOT = HERE.parent.parent.parent
CHECKPOINT = Path(sys.argv[1])
MODEL = json.loads(re.search(r'Object\.freeze\((.*)\);', (ROOT / 'lib/engine/model.js').read_text(), re.S)[1])
PROJECTION_WORD = 12


def write(name, content):
    """JSON a person can read: invisible characters are written as escapes."""
    text = json.dumps(content, ensure_ascii=False)
    text = ''.join(json.dumps(c)[1:-1] if c != ' ' and unicodedata.category(c)[0] in 'CZ' else c for c in text)
    (HERE / name).write_text(text.replace('], ["', '],\n["').replace('", "', '",\n"') + '\n', encoding='utf8')


def make_tokens():
    content = json.loads((HERE / 'tokens.json').read_text(encoding='utf8'))
    tokenizer = Tokenizer.from_file(str(CHECKPOINT / 'tokenizer.json'))
    tokenizer.no_padding()
    tokenizer.enable_truncation(MODEL['maximumTokens'])
    tokenizer.encode_special_tokens = True
    content['made'] = (f"The token ids of make.py, beside this file: the checkpoint's own tokenizer.json ({MODEL['repository']}, "
                       f"revision {MODEL['revision']}) in the Hugging Face library tokenizers {tokenizers.__version__}, cut at "
                       f"{MODEL['maximumTokens']} tokens, special tokens written in a text read as text.")
    content['texts'] = [[text, tokenizer.encode(text).ids] for text, _ in content['texts']]
    write('tokens.json', content)


def make_vectors():
    content = json.loads((HERE / 'vectors.json').read_text(encoding='utf8'))
    texts = content['posts'] + [MODEL['promptPrefix'] + prompt for prompt in content['prompts']]
    model = SentenceTransformer(str(CHECKPOINT), device='cpu').float()
    model.max_seq_length = MODEL['maximumTokens']
    packed = (ROOT / MODEL['file']).read_bytes()
    size = MODEL['dimensions']
    projection = numpy.frombuffer(packed, '<f4', size * size, int(numpy.frombuffer(packed, '<u4', 1, PROJECTION_WORD * 4)[0])).reshape(size, size)

    pooled, full = [], []
    with torch.no_grad():
        for text in texts:
            features = model[1](model[0](model.preprocess([text]) if hasattr(model, 'preprocess') else model.tokenize([text])))
            pooled.append(features['sentence_embedding'][0].numpy())
            full.append(model[2](features)['sentence_embedding'][0].numpy())
    unit = lambda rows: (rows := numpy.array(rows, 'f8')) / numpy.linalg.norm(rows, axis=1, keepdims=True)
    projected, full = unit(numpy.array(pooled, 'f8') @ projection.T), unit(full)
    similarities = full @ full.T
    difference = abs(projected @ projected.T - similarities).max()
    if difference > 1e-4: raise SystemExit(f'the projection of the packed model changes a similarity by {difference}')

    content['made'] = (f"The vectors of make.py, beside this file: the full-precision checkpoint ({MODEL['repository']}, revision "
                       f"{MODEL['revision']}) in sentence-transformers {sentence_transformers_version} and PyTorch {torch.__version__}, one text at a "
                       f"time, at most {MODEL['maximumTokens']} tokens; first the posts, then the prompts with the prompt prefix. similarities: the cosine "
                       f"similarity of the {full.shape[1]} numbers of text i and text j, row i holding j = 0 to i - 1. vectors: the same vectors as {size} "
                       f"numbers, through the projection of the packed model (scripts/pack-model.mjs), 16 bits each, little-endian, 1/32767 of one, base64.")
    content['similarities'] = [[round(float(value), 4) for value in similarities[i, :i]] for i in range(len(texts))]
    content['vectors'] = base64.b64encode(numpy.round(projected * 32767).astype('<i2').tobytes()).decode()
    write('vectors.json', content)
    print(f'{len(texts)} texts, {full.shape[1]} numbers each, projection within {difference:.1e}')


make_tokens()
make_vectors()
