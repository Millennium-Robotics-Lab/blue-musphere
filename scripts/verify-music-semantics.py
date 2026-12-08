# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=1.26,<3"]
# ///
"""Validate full music embedding coverage and cosine neighbors, not musical accuracy."""
import argparse
import json
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]


def verify(filename):
    data = json.loads(filename.read_text())
    library = json.loads((ROOT / 'public/library.json').read_text())
    originals = {t['id']: t for t in library['tracks']}
    records = data['tracks']
    ids = [t['trackId'] for t in records]
    assert len(ids) == len(set(ids)), 'Duplicate recording IDs'
    assert set(ids) == set(originals), 'Recording ID coverage differs from library'
    assert data['model']['dimensions'] == 768, 'Unexpected embedding dimension'
    by_id = {t['trackId']: t for t in records}
    section_count = 0
    for record in records:
        assert record['reviewStatus'] == 'not-listened', 'Model labels must remain unreviewed'
        assert record['audioHash'] == originals[record['trackId']]['audioHash'], 'Original hash mismatch'
        assert record['sections'], 'Missing sections'
        section_count += len(record['sections'])
        for embedding in [record['embedding']] + [s['embedding'] for s in record['sections']]:
            values = np.asarray(embedding)
            assert values.shape == (768,), 'Unexpected vector shape'
            assert np.isfinite(values).all(), 'Nonfinite vector'
            assert abs(np.linalg.norm(values) - 1) < .0001, 'Vector is not unit length'
        for candidates in [record['styleCandidates']] + [s['styleCandidates'] for s in record['sections']]:
            for facet in candidates.values():
                assert all(np.isfinite(item['score']) and -1.0001 <= item['score'] <= 1.0001 for item in facet), 'Invalid style score'
    vectors = np.asarray([r['embedding'] for r in records], dtype=np.float32)
    vectors /= np.linalg.norm(vectors, axis=1, keepdims=True)
    similarities = vectors @ vectors.T
    for i, record in enumerate(records):
        seen = {record['audioHash']}
        expected = []
        for j in np.argsort(-similarities[i], kind='stable'):
            if records[j]['audioHash'] in seen:
                continue
            seen.add(records[j]['audioHash'])
            expected.append(records[j]['trackId'])
        actual = record['neighbors']
        assert [n['trackId'] for n in actual] == expected[:20], 'Cosine ranking mismatch'
        neighbor_hashes = [by_id[n['trackId']]['audioHash'] for n in actual]
        assert len(set(neighbor_hashes)) == len(neighbor_hashes), 'Repeated identical neighbor audio'
        assert record['audioHash'] not in neighbor_hashes, 'Self or identical-file neighbor'
        for neighbor in actual:
            target = ids.index(neighbor['trackId'])
            assert abs(neighbor['score'] - float(similarities[i, target])) < .00001, 'Cosine score mismatch'
    return {'status': 'passed', 'recordings': len(records), 'sections': section_count,
            'distinctAudioHashes': len({r['audioHash'] for r in records}),
            'dimensions': 768, 'modelRevision': data['model']['revision'],
            'checks': ['Full library ID coverage', 'Original hash agreement', 'Finite unit section and track vectors',
                       'Exact top-20 cosine rankings', 'Identical-file exclusion', 'Unreviewed model-label status'],
            'limits': ['Does not verify musical accuracy, game relationships, or shared motifs.']}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', type=Path)
    args = parser.parse_args()
    print(json.dumps(verify(args.input), indent=2))
