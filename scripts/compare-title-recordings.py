# /// script
# dependencies = ["numpy", "scipy"]
# ///
"""Compare decoded waveforms; do not infer variant names from filenames."""
import json
import subprocess
from pathlib import Path
import numpy as np
from scipy.signal import correlate

ROOT = Path(__file__).resolve().parents[1]
paths = json.loads((ROOT / '.local/audio-files.json').read_text())
RATE = 8000

def decode(track_id):
    data = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', paths[track_id],
        '-f', 'f32le', '-ac', '1', '-ar', str(RATE), '-'])
    return np.frombuffer(data, dtype='<f4').astype(np.float64)

def compare(standard_id, variant_id):
    standard, variant = decode(standard_id), decode(variant_id)
    windows = []
    # Multiple independent excerpts distinguish a single matching phrase from a cut.
    for fraction in [0.05, 0.25, 0.5, 0.75, 0.9]:
        start = int((len(variant) - RATE * 5) * fraction)
        excerpt = variant[start:start + RATE * 5]
        excerpt = excerpt - excerpt.mean()
        width = len(excerpt)
        cs = np.concatenate(([0.], np.cumsum(standard)))
        cs2 = np.concatenate(([0.], np.cumsum(standard ** 2)))
        energy = cs2[width:] - cs2[:-width] - (cs[width:] - cs[:-width]) ** 2 / width
        numerator = correlate(standard, excerpt, mode='valid', method='fft')
        scores = numerator / np.sqrt(np.maximum(energy, 1e-20) * np.dot(excerpt, excerpt))
        best = int(np.argmax(np.abs(scores)))
        windows.append({'variantStartSeconds': start / RATE,
            'standardStartSeconds': best / RATE, 'offsetSeconds': (best-start) / RATE,
            'correlation': float(scores[best])})
        if '9f333ecfa90f37ad' in variant_id:
            windows[-1]['alternativeOffsetCorrelations'] = {
                str(offset): float(scores[start+int(offset*RATE)])
                for offset in [10.5, 34.5] if start+int(offset*RATE) < len(scores)}
    offsets = [w['offsetSeconds'] for w in windows]
    consistent_timing = max(offsets)-min(offsets) < .02
    strong_alignment = all(abs(w['correlation']) > .90 for w in windows)
    same_cut = all(abs(w['correlation']) > .98 for w in windows) and consistent_timing
    return {'standardId': standard_id, 'variantId': variant_id,
        'standardDurationSeconds': len(standard)/RATE, 'variantDurationSeconds': len(variant)/RATE,
        'sampleRate': RATE, 'windows': windows, 'consistentWaveformCut': same_cut,
        'consistentTimingOffset': consistent_timing, 'strongExcerptAlignment': strong_alignment,
        'alignedStartSeconds': offsets[0] if consistent_timing and strong_alignment else None,
        'alignedEndSeconds': offsets[0]+len(variant)/RATE if consistent_timing and strong_alignment else None,
        'limitation': 'Five decoded mono waveform excerpts. This does not establish an official name or in-game use.'}

pairs = [('ba-bgm-002-original', 'ba-bgm-variant-b0cbfb14acbc0ec3-original'),
    ('ba-bgm-042-original', 'ba-bgm-variant-9f333ecfa90f37ad-original'),
    ('ba-bgm-297-original', 'ba-bgm-10027-original')]
results = [compare(a, b) for a, b in pairs]
(ROOT/'research/title-recording-comparison.json').write_text(json.dumps(results, indent=2)+'\n')
for result in results:
    print(json.dumps(result))
