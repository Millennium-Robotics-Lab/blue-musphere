# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["essentia==2.1b6.dev1389", "numpy==2.5.5"]
# ///
"""Cache local, whole-recording pitch-class features. Never ship these caches."""
import argparse
import hashlib
import json
import subprocess
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import essentia.standard as es
import numpy as np

CACHE = Path('.local/melody-v1')
RATE, HOP, FPS = 44100, 256, 5


def support(audio, size):
    # Upper-register spectral peaks give supporting evidence when the lead changes.
    signal = audio[::2]
    width = 4096
    frequencies = np.fft.rfftfreq(width, 2 / RATE)
    bins = np.flatnonzero((frequencies >= 180) & (frequencies <= 2000))
    classes = np.rint(69 + 12 * np.log2(frequencies[bins] / 440)).astype(int) % 12
    frames = np.lib.stride_tricks.sliding_window_view(np.pad(signal, width // 2), width)[::1102]
    out = np.zeros((size, 12), np.float32)
    for offset in range(0, len(frames), 256):
        spec = np.abs(np.fft.rfft(frames[offset:offset+256] * np.hanning(width)))
        peaks = spec[:, bins]
        rows, cols = np.where((peaks > spec[:, bins-1]) & (peaks > spec[:, bins+1]))
        times = ((rows + offset) * 1102 * 2 * FPS // RATE).clip(max=size-1)
        np.add.at(out, (times, classes[cols]), peaks[rows, cols])
    return out


def extract(job):
    track, filename = job
    digest = hashlib.sha256(Path(filename).read_bytes()).hexdigest()
    if digest != track['audioHash']:
        raise ValueError(f"Hash mismatch: {track['id']}")
    dest = CACHE / f'{digest}.npz'
    if dest.exists():
        return
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-threads', '1', '-i', filename,
                                   '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-'])
    audio = np.frombuffer(raw, dtype='<f4').copy()
    pitch, confidence = es.PredominantPitchMelodia(hopSize=HOP, minFrequency=135,
                                                  maxFrequency=1800)(es.EqualLoudness()(audio))
    size = len(audio) * FPS // RATE
    times = np.arange(len(pitch)) * HOP * FPS // RATE
    keep = (times < size) & (pitch > 0) & (confidence > 0)
    classes = np.rint(69 + 12 * np.log2(pitch[keep] / 440)).astype(int) % 12
    lead = np.zeros((size, 12), np.float32)
    np.add.at(lead, (times[keep], classes), np.sqrt(confidence[keep]))
    backing = support(audio, size)
    if not np.isfinite(lead).all() or not np.isfinite(backing).all() or not lead.any():
        raise ValueError(f"Invalid features: {track['id']}")
    tmp = dest.with_suffix('.tmp.npz')
    np.savez_compressed(tmp, lead=lead, support=backing)
    tmp.replace(dest)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--jobs', type=int, default=8)
    parser.add_argument('--selection', type=Path)
    args = parser.parse_args()
    CACHE.mkdir(exist_ok=True, parents=True)
    files = json.loads(Path('.local/audio-files.json').read_text())
    library = {t['id']: t for t in json.loads(Path('public/library.json').read_text())['tracks']}
    ids = (json.loads(args.selection.read_text())['trackIds'] if args.selection else
           [t['id'] for t in json.loads(Path('public/atlas.json').read_text())['tracks']])
    with ProcessPoolExecutor(args.jobs) as pool:
        for i, _ in enumerate(pool.map(extract, [(library[k], files[k]) for k in ids]), 1):
            if i % 10 == 0 or i == len(ids):
                print(f'Extracted {i}/{len(ids)}', flush=True)
