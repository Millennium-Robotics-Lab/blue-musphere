# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.3.5", "scikit-learn==1.7.2"]
# ///
"""Independent reference check for the JS layout comparison calculations."""
import json
from pathlib import Path
import numpy as np
from sklearn.manifold import trustworthiness
from sklearn.decomposition import PCA
root=Path(__file__).resolve().parent.parent
library=json.loads((root/'public/library.json').read_text())
unique=list({t['audioHash']:t for t in library['tracks'] if t['measurement']}.values())
x=np.array([t['measurement']['features']['mfccMedian']+[np.log1p(t['measurement']['features']['transientRate']),np.log1p(t['measurement']['features']['spectralFlux'])] for t in unique])
median=np.median(x,axis=0)
iqr=np.quantile(x,.75,axis=0)-np.quantile(x,.25,axis=0)
x=np.clip((x-median)/np.where(iqr==0,1,iqr),-5,5)
y=np.array([[t['x'],t['y']] for t in unique])
actual=trustworthiness(x,y,n_neighbors=10)
selected=next(c for c in library['layouts']['candidates'] if c['id']==library['layouts']['selected'])
assert abs(actual-selected['quality']['trustworthiness'])<1e-8,(actual,selected)
pca=PCA(n_components=2).fit(x)
recorded=next(c for c in library['layouts']['candidates'] if c['id']=='pca')
assert abs(sum(pca.explained_variance_ratio_)-recorded['explainedVariance'])<1e-8
print(f'Independent sklearn check passed: trustworthiness {actual:.6f}; PCA explained variance {sum(pca.explained_variance_ratio_):.6f}.')
