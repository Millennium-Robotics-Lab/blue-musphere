# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3"]
# ///
import importlib.util
from pathlib import Path
import numpy as np
spec=importlib.util.spec_from_file_location('measurement',Path(__file__).with_name('measure-audio.py'))
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
sr=module.SR
time=np.arange(sr*4)/sr
sine=np.sin(2*np.pi*1000*time).astype(np.float32)
result=module.features(sine)
assert 990<result['centroidHz']<1010,result
high=module.features(np.sin(2*np.pi*4000*time).astype(np.float32))
assert 3990<high['centroidHz']<4010,high
assert high['centroidHz']>result['centroidHz']
assert len(result['mfccMedian'])==12 and np.isfinite(result['mfccMedian']).all()
quiet=module.features(sine*.02)
assert abs(quiet['centroidHz']-result['centroidHz'])<1
try:
    module.features(np.zeros(sr,dtype=np.float32))
except ValueError:
    pass
else:
    raise AssertionError('Silence should be reported as missing measurement, not a valid music feature.')
print('Passed: known-frequency centroid, level invariance, finite timbral features, and explicit silence handling.')
