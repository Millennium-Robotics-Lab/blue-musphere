# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3"]
# ///
"""Independently hash, probe, and measure local OST files. No semantic labels."""
import concurrent.futures
import hashlib
import json
import os
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path
import numpy as np
from scipy.fft import dct
from scipy.signal import find_peaks

ROOT = Path(__file__).resolve().parent.parent
VERSION = 1
SR, FFT, HOP, EXCERPT = 22050, 2048, 512, 12.0
input_path = ROOT / '.local/audio-input.json'
manifest = json.loads((input_path if input_path.exists() else ROOT / '.local/audio-files.json').read_text())
if not os.environ.get('BA_LIBRARY_ROOT'):
    raise SystemExit('Set BA_LIBRARY_ROOT to the local audio library directory.')
base = Path(os.environ['BA_LIBRARY_ROOT'])
catalog = json.loads((base / 'catalog.json').read_text())
expected = {str(base / t['original']): t for t in catalog['tracks']}
cache_path = ROOT / '.local/audio-measurements.json'
cache = json.loads(cache_path.read_text()) if cache_path.exists() else {}
previous = cache.get('byHash', {}) if cache.get('version') == VERSION else {}

freq = np.fft.rfftfreq(FFT, 1 / SR)
mel = lambda f: 2595 * np.log10(1 + f / 700)
unmel = lambda m: 700 * (10 ** (m / 2595) - 1)
edges = unmel(np.linspace(mel(30), mel(SR / 2), 34))
filters = np.maximum(0, np.minimum((freq[None,:] - edges[:-2,None]) / (edges[1:-1,None] - edges[:-2,None]), (edges[2:,None] - freq[None,:]) / (edges[2:,None] - edges[1:-1,None])))
filters /= np.maximum(filters.sum(axis=1, keepdims=True), 1e-12)


def features(pcm):
    frames = np.lib.stride_tricks.sliding_window_view(pcm, FFT)[::HOP]
    rms = np.sqrt(np.mean(frames ** 2, axis=1))
    active = rms > max(float(rms.max()) * .025, 1e-6)
    if active.sum() < 8:
        raise ValueError('Too little active audio in sampled excerpt')
    spectrum = np.abs(np.fft.rfft(frames * np.hanning(FFT), axis=1))
    total = spectrum.sum(axis=1) + 1e-12
    shape = spectrum / total[:,None]
    centroid = shape @ freq
    rolloff = freq[np.argmax(np.cumsum(shape,axis=1) >= .85, axis=1)]
    flatness = np.exp(np.mean(np.log(spectrum + 1e-10),axis=1)) / (np.mean(spectrum,axis=1) + 1e-10)
    zcr = np.mean(np.diff(np.signbit(frames),axis=1),axis=1)
    flux = np.maximum(0,np.diff(shape,axis=0)).sum(axis=1)
    valid_flux = flux[active[1:]]
    median = np.median(valid_flux)
    mad = np.median(np.abs(valid_flux - median))
    peaks,_ = find_peaks(flux, height=median+1.5*mad, prominence=max(.005,mad*.5), distance=round(.12*SR/HOP))
    peaks = peaks[active[1:][peaks]]
    active_seconds = float(active[1:].sum() * HOP / SR)
    # DCT of normalized log-mel spectral shape. Exclude the energy coefficient.
    mel_power = (spectrum ** 2) @ filters.T
    mel_power /= np.maximum(mel_power.sum(axis=1,keepdims=True),1e-20)
    mfcc = dct(np.log(np.maximum(mel_power,1e-10)),type=2,norm='ortho',axis=1)[:,1:13]
    return dict(
        centroidHz=float(np.median(centroid[active])),
        rolloffHz=float(np.median(rolloff[active])),
        spectralFlatness=float(np.median(flatness[active])),
        zeroCrossingRate=float(np.median(zcr[active])),
        spectralFlux=float(np.mean(valid_flux)),
        transientRate=len(peaks)/max(.1,active_seconds),
        activeSeconds=active_seconds,
        mfccMedian=np.median(mfcc[active],axis=0).tolist(),
    )


def process(item):
    asset_id, entry = item
    filename = entry['path'] if isinstance(entry, dict) else entry
    source = expected.get(filename, {})
    expected_hash = entry.get('expectedHash') if isinstance(entry, dict) else source.get('sha256')
    record = dict(id=asset_id, expectedHash=expected_hash, catalogDuration=source.get('duration_seconds'))
    try:
        media = Path(filename)
        actual_hash = hashlib.file_digest(media.open('rb'), 'sha256').hexdigest()
        record.update(actualHash=actual_hash, bytes=media.stat().st_size, hashMatches=(actual_hash == record['expectedHash']) if record['expectedHash'] else None)
        if actual_hash in previous:
            measurement = previous[actual_hash]
        else:
            probe = json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration:stream=codec_name,codec_type,sample_rate,channels,duration','-of','json',filename]))
            stream = next(s for s in probe['streams'] if s['codec_type'] == 'audio')
            duration = float(probe.get('format',{}).get('duration') or stream['duration'])
            if duration <= .5:
                raise ValueError('Audio duration is too short')
            seconds = min(EXCERPT,duration)
            starts = [max(0,min(duration-seconds,duration*f-seconds/2)) for f in [.15,.5,.85]]
            starts = sorted(set(round(s,3) for s in starts))
            excerpts = []
            for start in starts:
                pcm = np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-threads','1','-ss',str(start),'-t',str(seconds),'-i',filename,'-map','0:a:0','-vn','-ac','1','-ar',str(SR),'-f','f32le','-']),dtype='<f4')
                excerpt = features(pcm)
                excerpt.update(startSeconds=start, durationSeconds=len(pcm)/SR)
                excerpts.append(excerpt)
            measurement = dict(duration=duration,codec=stream['codec_name'],sampleRate=int(stream['sample_rate']),channels=int(stream['channels']),excerpts=excerpts)
            measurement['features'] = {key:np.median([e[key] for e in excerpts],axis=0).tolist() for key in ['centroidHz','rolloffHz','spectralFlatness','zeroCrossingRate','spectralFlux','transientRate','mfccMedian']}
        record.update(status='measured',measurement=measurement)
        delta = abs(measurement['duration'] - float(record['catalogDuration'] or 0))
        record['durationDifferenceSeconds'] = round(delta,4)
    except Exception as error:
        record.update(status='failed',error=str(error)[:500])
    return asset_id,record

if __name__ == '__main__':
    start_time=time.monotonic()
    records={}
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for i,(asset_id,record) in enumerate(pool.map(process,manifest.items()),1):
            records[asset_id]=record
            if i%25==0 or i==len(manifest):
                print(f'Checked {i}/{len(manifest)} recordings ({time.monotonic()-start_time:.0f}s)',flush=True)
    by_hash={r['actualHash']:r['measurement'] for r in records.values() if r['status']=='measured'}
    output=dict(version=VERSION,checkedAt=datetime.now(timezone.utc).isoformat(),method=dict(sampleRate=SR,fftSize=FFT,hopSize=HOP,excerptSeconds=EXCERPT,positions=[.15,.5,.85],aggregation='Median across up to three excerpts; not a full-track description',transients='Peaks in normalized positive spectral flux; not BPM or perceived energy',timbre='12 non-energy coefficients from DCT of normalized log-mel power; robust dataset standardization'),records=records,byHash=by_hash)
    cache_path.write_text(json.dumps(output,indent=2)+'\n')
    summary=dict(records=len(records),measured=sum(r['status']=='measured' for r in records.values()),failed=sum(r['status']!='measured' for r in records.values()),hashMismatches=sum(r.get('hashMatches') is False for r in records.values()),durationDifferencesOverOneSecond=sum(r.get('durationDifferenceSeconds',0)>1 for r in records.values()),uniqueAudioHashes=len(by_hash))
    print(json.dumps(summary),flush=True)
