import pyarrow.parquet as pq, io, hashlib, numpy as np, pandas as pd, soundfile as sf, soxr, pickle
from collections import defaultdict
S='/tmp/claude-0/s/429788501191/scratchpad/exp/'
enc={'anger':0,'happiness':1,'neutral':2,'sadness':3}; out=[]
for d in ('cafe','oreau','ravdess','crema_d'):
    g=defaultdict(list)
    for r in pq.read_table(S+f'data/{d}.parquet').to_pylist():
        if r['emotion'] not in enc: continue
        x,sr=sf.read(io.BytesIO(r['audio']['bytes']),dtype='float32'); x=x if x.ndim==1 else x.mean(1)
        if sr!=16000: x=soxr.resample(x,sr,16000)
        g[hashlib.sha256(x.tobytes()).digest()].append(dict(ds=d,y=enc[r['emotion']],spk=f"{d}:{r['speaker_id']}",text=r['transcription'],x=x))
    dup=[v for v in g.values() if len(v)>1]; rows=[v[0] for v in g.values() if len(v)==1]
    if d=='crema_d':
        sp=sorted({r['spk'] for r in rows}); keep=set(np.random.default_rng(0).choice(sp,40,replace=False)); rows=[r for r in rows if r['spk'] in keep]
    print(d,len(rows),'dups dropped',len(dup),'spk',len({r['spk'] for r in rows}),np.bincount([r['y'] for r in rows]),'silent',sum(np.abs(r['x']).max()<1e-4 for r in rows))
    out+=rows
for r in out: r['x']=(r['x']*0.95/max(np.abs(r['x']).max(),1e-6)).astype('float32')
pickle.dump(out,open(S+'clips.pkl','wb')); print(len(out),sum(len(r['x']) for r in out)/16000/60,'min')
