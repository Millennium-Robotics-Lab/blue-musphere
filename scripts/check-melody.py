# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy==2.5.5", "numba==0.68.1"]
# ///
"""Synthetic invariance checks and a shuffled-time negative control on local features."""
from concurrent.futures import ThreadPoolExecutor
from importlib import import_module
import json
from pathlib import Path
import sys

matcher = import_module('analyze-melody')
import numpy as np

rng = np.random.default_rng(4021)
x = np.repeat(np.eye(12)[rng.integers(0, 12, size=80)], 3, axis=0)
base = matcher.features(x, x)
same = matcher.compare(base, base)
shifted = np.roll(x, 5, axis=1)
assert matcher.compare(base, matcher.features(shifted, shifted))[0] >= same[0] * .99
stretch = np.repeat(x[::3], 4, axis=0)
assert matcher.compare(base, matcher.features(stretch, stretch))[0] > same[0] * .45
shuffled = rng.permutation(x)
assert matcher.compare(base, matcher.features(shuffled, shuffled))[0] < same[0] * .2
local = matcher.align(np.pad(np.eye(20, dtype=np.float32), ((5, 3), (11, 8))))
assert local[1:] == (5, 25, 11, 31)
assert matcher.align(np.zeros((10, 12), dtype=np.float32))[0] == 0
chroma = matcher.chroma_features(x)
reference = matcher.compare_arrangement(chroma, chroma)
assert reference[1:] == [0, len(x) / matcher.FPS, 0, len(x) / matcher.FPS]
for offset in range(12):
    transposed = matcher.chroma_features(np.roll(x, offset, axis=1))
    assert matcher.compare_arrangement(chroma, transposed)[0] >= reference[0] * .99
assert matcher.compare_arrangement(chroma, matcher.chroma_features(shuffled))[0] < reference[0] * .3
print('Passed key shift, tempo, shuffle, passage timing and silence checks.')
if '--controls' not in sys.argv:
    sys.exit()

arrangement = '--arrangement' in sys.argv
method = 'arrangement' if arrangement else 'melody'
rows = json.loads(Path('public/melody-layout.json').read_text())['tracks']
layout = [{**t, **t[method]} for t in rows]
full = json.loads(Path(f'research/{method}/full.json').read_text())
assert full['ids'] == [t['id'] for t in layout]
features = []
for t in layout:
    with np.load(f".local/melody-v1/{t['audioHash']}.npz") as cache:
        features.append(matcher.chroma_features(cache['support']) if arrangement else
                        matcher.features(cache['lead'], cache['support']))

# Preserve local texture and key. Break the phrase order in the second track
# by randomly permuting two-second blocks of contextualized features.
def control(job):
    i, j, seed = job
    x = features[j][0]
    parts = np.array_split(np.arange(len(x)), max(1, len(x) // (5 if arrangement else 10)))
    order = np.random.default_rng(seed).permutation(len(parts))
    indices = np.concatenate([parts[k] for k in order])
    if arrangement:
        return matcher.compare_arrangement(features[i], np.ascontiguousarray(features[j][:, indices, :]))[0]
    return matcher.compare(features[i], (x[indices], features[j][1]))[0]


raw = {(a,b): score for a,b,score,*_ in full['pairs']}
groups = {'first': [], 'strong': []}
for i, t in enumerate(layout):
    for rank, (j, score, a,b,c,d) in enumerate(t['matches'][:4]):
        if rank == 0:
            groups['first'].append((i,j))
        if i < j and j in t['priority']:
            groups['strong'].append((i,j))
results = {}
with ThreadPoolExecutor(8) as pool:
    for name, pairs in groups.items():
        jobs = [(i,j,4021 + 10*k + trial) for k,(i,j) in enumerate(pairs) for trial in range(10)]
        values = np.array(list(pool.map(control, jobs))).reshape(len(pairs),10)
        original = np.array([raw[min(i,j),max(i,j)] for i,j in pairs])
        results[name] = dict(pairs=len(pairs), trials=10, exceededAll=int((original > values.max(axis=1)).sum()),
                             medianRatio=round(float(np.median(original / np.median(values, axis=1))), 3))
print(results)
Path(f'research/{method}/controls.json').write_text(json.dumps(results,indent=2)+'\n')
