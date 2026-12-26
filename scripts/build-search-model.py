"""
Builds public/ai/search-v1.onnx and search-v1.txt: the small language model behind the tool search
(src/utils/searchBrain.ts, src/utils/search.worker.ts).

Source: TaylorAI/bge-micro-v2 (MIT), a 3-layer BERT that turns a sentence into a vector for its meaning.
Its weights are cut from 32 to 4 bits (69 MB to 11 MB), which cost no accuracy on our test searches.

    python3 -m venv env && env/bin/pip install onnx==1.19.1 onnxruntime==1.19.2 sympy
    env/bin/python scripts/build-search-model.py [folder with onnx/model.onnx and tokenizer.json]

Only needed to change the model; the output is committed. Give a changed model a new name (v2...),
here and in search.worker.ts, because browsers keep the file.
"""
import hashlib, json, os, sys, urllib.request
import numpy as np, onnx
from onnx import TensorProto, helper, numpy_helper
from onnxruntime.quantization.matmul_4bits_quantizer import MatMul4BitsQuantizer

BASE = 'https://huggingface.co/TaylorAI/bge-micro-v2/resolve/3edf6d7de0faa426b09780416fe61009f26ae589/'
SHA = {
    'onnx/model.onnx': '9f705befe60d00ca3d8d14c9dd61a3ecfca9f1920a39fbc4a5b056c0ccd977d4',
    'tokenizer.json': 'cb374d6bc042c22455946f4e09a89d29882a199fdaf8fb25be00dc8b8857a448',
}
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'ai')
BLOCK = 32


def load(name):
    data = open(os.path.join(sys.argv[1], name), 'rb').read() if len(sys.argv) > 1 else urllib.request.urlopen(BASE + name).read()
    if hashlib.sha256(data).hexdigest() != SHA[name]:
        raise SystemExit(f'{name} is not the expected file')
    return data


quantizer = MatMul4BitsQuantizer(onnx.load_model_from_string(load('onnx/model.onnx')), BLOCK, False, accuracy_level=4)
quantizer.process()
model = quantizer.model.model
graph = model.graph

# The word and position tables, which the quantizer above leaves alone. Two 4-bit numbers share a byte:
# number d in the low half and number d + half in the high half, so unpacking is just a join. It is written
# with basic operators because ONNX Runtime's own GatherBlockQuantized fails to start in browsers (1.21).
tables = {t.name: t for t in graph.initializer if len(t.dims) == 2 and t.dims[0] >= 512}
for node in list(graph.node):
    if node.op_type != 'Gather' or node.input[0] not in tables:
        continue
    table = tables[node.input[0]]
    a = numpy_helper.to_array(table).astype(np.float32)
    rows, dims = a.shape
    half = dims // 2
    blocks = a.reshape(rows, dims // BLOCK, BLOCK)
    # the largest number of each block becomes -8, so the full 4-bit range is used
    scale = np.take_along_axis(blocks, np.abs(blocks).argmax(2)[..., None], 2)[..., 0] / -8
    scale[scale == 0] = 1
    q = (np.clip(np.rint(blocks / scale[..., None]), -8, 7) + 8).astype(np.uint8).reshape(rows, dims)
    n = table.name.replace('.', '_')
    ids = node.input[1]
    for name, value in {
        'packed': q[:, :half] | (q[:, half:] << 4),
        'scale': scale.astype(np.float32)[..., None],
        '16': np.array(16, np.float32),
        '8': np.array(8, np.float32),
        'blocks': np.array([0, 0, dims // BLOCK, BLOCK], np.int64),
        'flat': np.array([0, 0, dims], np.int64),
    }.items():
        graph.initializer.append(numpy_helper.from_array(value, f'{n}_{name}'))
    make = lambda op, inputs, out, **k: helper.make_node(op, [f'{n}_{x}' if x != ids else x for x in inputs], [f'{n}_{out}'], **k)
    steps = [
        make('Gather', ['packed', ids], 'bytes', axis=0),
        make('Cast', ['bytes'], 'both', to=TensorProto.FLOAT),
        make('Div', ['both', '16'], 'shifted'),
        make('Floor', ['shifted'], 'high'),
        make('Mul', ['high', '16'], 'high16'),
        make('Sub', ['both', 'high16'], 'low'),
        make('Concat', ['low', 'high'], 'joined', axis=2),
        make('Sub', ['joined', '8'], 'signed'),
        make('Reshape', ['signed', 'blocks'], 'inblocks'),
        make('Gather', ['scale', ids], 'scales', axis=0),
        make('Mul', ['inblocks', 'scales'], 'scaled'),
        helper.make_node('Reshape', [f'{n}_scaled', f'{n}_flat'], list(node.output)),
    ]
    at = list(graph.node).index(node)
    graph.node.remove(node)
    for k, step in enumerate(steps):
        graph.node.insert(at + k, step)
    graph.initializer.remove(table)
model.ir_version = max(model.ir_version, 10)

os.makedirs(OUT, exist_ok=True)
onnx.save(model, os.path.join(OUT, 'search-v1.onnx'))
# one word piece per line; the line number is its id
vocab = json.loads(load('tokenizer.json'))['model']['vocab']
pieces = sorted(vocab, key=vocab.get)
assert [vocab[p] for p in pieces] == list(range(len(pieces))) and not any('\n' in p for p in pieces)
open(os.path.join(OUT, 'search-v1.txt'), 'w', encoding='utf-8', newline='\n').write('\n'.join(pieces))
print(len(pieces), 'word pieces,', os.path.getsize(os.path.join(OUT, 'search-v1.onnx')), 'bytes')
