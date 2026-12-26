# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy==2.5.5", "numba==0.68.1"]
# ///
"""Find high-scoring local alignments, without consulting titles or composer credits."""
import argparse
import json
import os
from concurrent.futures import ThreadPoolExecutor
from itertools import combinations
from pathlib import Path

os.environ['OPENBLAS_NUM_THREADS'] = '1'
import numpy as np
from numba import njit

FPS = 5


def unit(x):
    return x / np.maximum(np.linalg.norm(x, axis=-1, keepdims=True), 1e-7)


def features(lead, support):
    backing = unit(support)
    profile = backing.mean(axis=0)
    # Reduce the effect of repeating accompaniments. Keep unvoiced bins weak.
    x = unit(lead) * .6 + backing * .4
    # Remove sustained tones using an 8-second neighborhood.
    rolling = np.cumsum(np.pad(x, ((21, 20), (0, 0)), mode='edge'), axis=0)
    x -= (rolling[41:] - rolling[:-41]) / 41
    x -= x.mean(axis=1, keepdims=True)
    x = x / np.maximum(np.linalg.norm(x, axis=1, keepdims=True), .45)
    # Match the surrounding movement as well as each instantaneous pitch.
    padded = np.pad(x, ((2, 2), (0, 0)))
    x = np.hstack([x * np.sqrt(.6), padded[:-4] * np.sqrt(.2), padded[4:] * np.sqrt(.2)])
    x *= np.where(lead.any(axis=1, keepdims=True), 1., .55)
    return np.ascontiguousarray(x, np.float32), unit(profile - profile.mean())


@njit(nogil=True, cache=True)
def align(similarity):
    # Smith-Waterman with bounded slope. Each step advances in both tracks.
    n, m = similarity.shape
    dp = np.zeros((3, m + 2), np.float32)
    origin = np.zeros((3, m + 2), np.int32)
    best, start, end_i, end_j = 0., 0, 0, 0
    for i in range(n):
        row, prev, older = i % 3, (i + 2) % 3, (i + 1) % 3
        for j in range(m):
            a = dp[prev, j+1]
            b = dp[older, j+1] - .16
            c = dp[prev, j] - .16
            value = max(a, b, c)
            if value <= 0:
                pos = i * m + j
            elif value == a:
                pos = origin[prev, j+1]
            elif value == b:
                pos = origin[older, j+1]
            else:
                pos = origin[prev, j]
            score = max(0., value + similarity[i, j] - .29)
            dp[row, j+2] = score
            origin[row, j+2] = pos
            if score > best:
                best, start, end_i, end_j = score, pos, i + 1, j + 1
    return best, start // m, end_i, start % m, end_j


def compare(left, right):
    a, pa = left
    b, pb = right
    # Always test the original key and the two strongest global key offsets.
    shifts = np.argsort([pa @ np.roll(pb, k) for k in range(12)])[-2:]
    candidates = [align(a @ np.roll(b.reshape(len(b), -1, 12), k, axis=2).reshape(b.shape).T) for k in sorted({0, *shifts})]
    score, *intervals = max(candidates)
    return [round(score, 5), *(t / FPS for t in intervals)]


def chroma_features(support):
    """Pool two frames, remove the local background, then cache every key shift."""
    x = np.log1p(support / np.maximum(support.mean(axis=1, keepdims=True), 1e-6) * 5)
    x = x[:len(x)//2*2].reshape(-1, 2, 12).mean(axis=1)
    x -= x.mean(axis=1, keepdims=True)
    rolling = np.pad(x, ((13, 12), (0, 0)), mode='edge').cumsum(axis=0)
    x -= (rolling[25:] - rolling[:-25]) / 25
    x = unit(x)
    return np.stack([np.roll(x, k, axis=1) for k in range(12)])


def compare_arrangement(left, right):
    score, *intervals = max(align(left[0] @ shifted.T) for shifted in right)
    return [score, *(2 * t / FPS for t in intervals)]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--jobs', type=int, default=8)
    parser.add_argument('--selection', type=Path)
    parser.add_argument('--method', choices=['melody', 'arrangement'], default='melody')
    args = parser.parse_args()
    arrangement = args.method == 'arrangement'
    compare_pair = compare_arrangement if arrangement else compare
    library = {t['id']: t for t in json.loads(Path('public/library.json').read_text())['tracks']}
    ids = (json.loads(args.selection.read_text())['trackIds'] if args.selection else
           [t['id'] for t in json.loads(Path('public/atlas.json').read_text())['tracks']])
    hashes = [library[k]['audioHash'] for k in ids]
    data = []
    for digest in hashes:
        with np.load(f'.local/melody-v1/{digest}.npz') as arrays:
            data.append(chroma_features(arrays['support']) if arrangement else
                        features(arrays['lead'], arrays['support']))

    def pair(indices):
        i, j = indices
        return [i, j, *compare_pair(data[i], data[j])]

    pair((0, 1))
    pairs = []
    with ThreadPoolExecutor(args.jobs) as pool:
        for result in pool.map(pair, combinations(range(len(ids)), 2)):
            pairs.append(result)
            if len(pairs) % 5000 == 0:
                print('Compared', len(pairs), flush=True)
    output = Path('research') / args.method / ('pilot.json' if args.selection else 'full.json')
    output.parent.mkdir(parents=True, exist_ok=True)
    tmp = output.with_suffix('.tmp')
    tmp.write_text(json.dumps(dict(version=1, method=args.method, ids=ids, hashes=hashes, pairs=pairs), allow_nan=False))
    tmp.replace(output)
    print(output, len(pairs), 'pairs')


if __name__ == '__main__':
    main()
