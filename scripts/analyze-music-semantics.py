# /// script
# requires-python = ">=3.11,<3.13"
# dependencies = ["tensorflow-cpu==2.20.0", "numpy>=1.26,<3", "sentencepiece==0.2.1", "huggingface-hub>=0.34,<2"]
# ///
"""Offline MusicCoCa style retrieval. Never treats retrieval scores as probabilities."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
from datetime import datetime, timezone

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
MODEL_PATH = 'savedmodels/musiccoca_mv212f_cpu_novocab'
VOCAB_PATH = 'vocabularies/musiccoca_mv212f_vocab.model'


def unit(values):
    values = np.asarray(values, dtype=np.float32)
    norm = np.linalg.norm(values, axis=-1, keepdims=True)
    if not np.isfinite(values).all() or (norm < 1e-8).any():
        raise ValueError('Invalid or zero embedding')
    return values / norm


def rank_styles(vector, text_vectors, vocabulary, count=5):
    scores = unit(text_vectors) @ unit(vector)
    return [{'id': vocabulary[i]['id'], 'score': float(scores[i])}
            for i in np.argsort(-scores, kind='stable')[:count]]


def facet_candidates(vector, text_vectors, vocabulary):
    result = {}
    for facet in sorted({item['facet'] for item in vocabulary}):
        indices = [i for i, item in enumerate(vocabulary) if item['facet'] == facet]
        result[facet] = rank_styles(vector, text_vectors[indices], [vocabulary[i] for i in indices], 3)
    return result


def sample_starts(duration):
    if not np.isfinite(duration) or duration <= 0:
        raise ValueError('Duration must be positive')
    # Even sampling is reproducible; these are sections, not detected musical boundaries.
    return sorted(set(round(max(0, min(duration - 10, duration * f - 5)), 3)
                      for f in (.1, .3, .5, .7, .9)))


def load_model(cache, revision):
    import tensorflow as tf
    import sentencepiece as spm
    from huggingface_hub import snapshot_download
    location = Path(snapshot_download('google/magenta-realtime', revision=revision,
                    allow_patterns=[MODEL_PATH + '/**', VOCAB_PATH], cache_dir=cache))
    encoder = tf.saved_model.load(str(location / MODEL_PATH))
    vocabulary = spm.SentencePieceProcessor(model_file=str(location / VOCAB_PATH))

    def text(prompt):
        tokens = [1] + vocabulary.encode(prompt.lower())[:127]
        mask = [0.] * len(tokens) + [1.] * (128 - len(tokens))
        tokens += [0] * (128 - len(tokens))
        return encoder.signatures['embed_text'](
            inputs_0=tf.constant([tokens], tf.int32),
            inputs_0_1=tf.constant([mask], tf.float32))['contrastive_txt_embed'].numpy()[0]

    def audio(samples):
        return encoder.signatures['embed_music'](
            inputs_0=tf.constant([samples], tf.float32))['contrastive_music_embed'].numpy()[0]
    return text, audio, location.name


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--limit', type=int, default=30)
    parser.add_argument('--ids', nargs='*', help='Explicit recording IDs; otherwise deterministic spread across composers')
    parser.add_argument('--selection', type=Path, help='JSON file containing trackIds for a reproducible review set')
    parser.add_argument('--revision', default='main', help='HF revision; resolved commit is recorded')
    parser.add_argument('--cache', default=str(Path.home() / '.cache/blue-musphere/musiccoca'))
    parser.add_argument('--output', type=Path, default=ROOT / 'research/music/pilot.json')
    parser.add_argument('--plan', action='store_true', help='Check local inputs without loading/downloading a model')
    args = parser.parse_args()
    if args.selection:
        if args.ids:
            parser.error('Use --selection or --ids, not both')
        args.ids = json.loads(args.selection.read_text())['trackIds']
    if args.limit < 2:
        parser.error('--limit must be at least 2')
    library = json.loads((ROOT / 'public/library.json').read_text())
    files = json.loads((ROOT / '.local/audio-files.json').read_text())
    vocabulary = json.loads((ROOT / 'research/music/style-vocabulary.json').read_text())['styles']
    tracks = sorted(library['tracks'], key=lambda t: (t['composer'], t['id']))
    if args.ids:
        unknown = set(args.ids) - {t['id'] for t in tracks}
        if unknown:
            parser.error(f'Unknown IDs: {sorted(unknown)}')
        tracks = [t for t in tracks if t['id'] in args.ids]
    else:
        # Spread across the catalog rather than selecting only the first composer.
        tracks = [tracks[i] for i in np.linspace(0, len(tracks)-1, min(args.limit, len(tracks)), dtype=int)]
    plan = [{'trackId': t['id'], 'exists': Path(files[t['id']]).is_file(),
             'starts': sample_starts(t['duration'])} for t in tracks]
    if args.plan:
        print(json.dumps({'model': 'MusicCoCa mv212f', 'styles': len(vocabulary), 'tracks': plan}, indent=2))
        return
    if not all(p['exists'] for p in plan):
        raise FileNotFoundError('Selected original recordings are missing; inspect --plan')
    os.environ.setdefault('TF_CPP_MIN_LOG_LEVEL', '2')
    embed_text, embed_audio, revision = load_model(args.cache, args.revision)
    text_vectors = unit([embed_text(s['prompt']) for s in vocabulary])
    records = []
    for track, item in zip(tracks, plan):
        filename = Path(files[track['id']])
        audio_hash = hashlib.sha256(filename.read_bytes()).hexdigest()
        if track.get('audioHash') and track['audioHash'] != audio_hash:
            raise ValueError(f"Original recording changed: {track['id']}")
        sections, vectors = [], []
        for start in item['starts']:
            decoded = subprocess.run(['ffmpeg', '-v', 'error', '-ss', str(start), '-i', str(filename),
                '-t', '10', '-ar', '16000', '-ac', '1', '-f', 'f32le', 'pipe:1'], check=True, capture_output=True)
            samples = np.frombuffer(decoded.stdout, dtype='<f4')
            if not len(samples):
                raise ValueError(f"Empty decoded section: {track['id']}")
            actual_seconds = len(samples) / 16000
            samples = np.pad(samples[:160000], (0, max(0, 160000-len(samples))))
            vector = unit(embed_audio(samples))
            vectors.append(vector)
            sections.append({'startSeconds': start, 'decodedSeconds': actual_seconds,
                'styleCandidates': facet_candidates(vector, text_vectors, vocabulary), 'embedding': vector.tolist()})
        pooled = unit(np.mean(vectors, axis=0))
        records.append({'trackId': track['id'], 'audioHash': audio_hash, 'reviewStatus': 'not-listened',
            'embedding': pooled.tolist(), 'sections': sections,
            'styleCandidates': facet_candidates(pooled, text_vectors, vocabulary)})
        print(f"Embedded {track['id']}", flush=True)
    vectors = unit([r['embedding'] for r in records])
    similarities = vectors @ vectors.T
    for i, record in enumerate(records):
        seen_hashes = {record['audioHash']}
        neighbors = []
        for j in np.argsort(-similarities[i], kind='stable'):
            if records[j]['audioHash'] in seen_hashes:
                continue
            seen_hashes.add(records[j]['audioHash'])
            neighbors.append({'trackId': records[j]['trackId'], 'score': float(similarities[i,j])})
        record['neighbors'] = neighbors[:20]
    output = {'version': 1, 'createdAt': datetime.now(timezone.utc).isoformat(),
        'model': {'id': 'google/magenta-realtime', 'revision': revision, 'asset': MODEL_PATH, 'dimensions': 768},
        'vocabularySha256': hashlib.sha256((ROOT / 'research/music/style-vocabulary.json').read_bytes()).hexdigest(),
        'method': 'Cosine similarity of L2-normalized MusicCoCa embeddings; mean normalized section embeddings for track retrieval',
        'limits': ['Scores are rankings within candidate vocabulary, not calibrated probabilities or confirmed genre labels.',
                  'Neighbors are limited to this run. No game context or melody identity is inferred.',
                  'Sections are evenly sampled, not detected verse/chorus boundaries.',
                  'Listening review is required before replacing the public map.'],
        'vocabulary': vocabulary, 'tracks': records}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    temporary = args.output.with_suffix('.tmp')
    temporary.write_text(json.dumps(output, indent=2) + '\n')
    temporary.replace(args.output)


if __name__ == '__main__':
    main()
