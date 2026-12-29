# post hoc: repeat the Whisper tests on padded CaFE features (the project's setting). CaFE only, serial, low memory.
import sys; sys.path.insert(0,'/tmp/claude-0/s/429788501191/scratchpad/exp')
from common_lite import *
part=sys.argv[1]; ix=IX['cafe']            # CaFE clips are indices 0..503 in clips.pkl
def fe(name,l):
    out=None
    for f in sorted(glob.glob(S+f'feat/{name}_?.npz')):
        q=np.load(f); i=q['idx']; k=i<N; P=q['P'][k][:,l]
        if out is None: out=np.full((N,)+P.shape[1:],np.nan,'float32')
        out[i[k]]=P
    assert not np.isnan(out).any(); return out
def z(X):
    Z=X.copy()
    for s in set(spk): q=spk==s; Z[q]=(X[q]-X[q].mean(0))/(X[q].std(0)+1e-3)
    return Z
def leak(X,rep):
    rng=np.random.default_rng(rep); g=groups(ix,6,rep); t=np.unique(text,return_inverse=True)[1]; a=np.zeros(N); b=a.copy()
    for f in range(6):
        for s in range(6):
            q=(g==f)&(t==s); B=ix[(g!=f)&(t!=s)]; pool=ix[g!=f]
            A=np.concatenate([rng.choice(pool[y[pool]==c],(y[B]==c).sum(),replace=False) for c in range(4)])
            a[q]=fit(X[A],y[A])(X[ix[q]]).argmax(1)==y[ix[q]]; b[q]=fit(X[B],y[B])(X[ix[q]]).argmax(1)==y[ix[q]]
    return a,b
M='whisper-medium'
if part=='a':
    ok={l:cv(fe(M+'_pad',l),ix,6) for l in (0,4,8,10,12,14,16,18,20,22,24)}
    show('padded medium: block 24 -> 16',ix,ok[24],ok[16]); print('   by block',' '.join(f'{l}:{ur(*counts(ix,o)):.0f}' for l,o in ok.items()),flush=True)
    for m,l in((M,16),('whisper-small',8),('whisper-base',4)): show(f'{m} block {l}: padded -> cropped',ix,cv(fe(m+'_pad',l),ix,6),cv(fe(m+'_crop',l),ix,6))
if part=='b':
    p24,p16,w6,w12=fe(M+'_pad',24),fe(M+'_pad',16),fe('wavlm-base-plus_raw',6),fe('wavlm-base-plus_raw',12); c={k:cv(v,ix,6) for k,v in dict(p24=p24,p16=p16,w6=w6,w12=w12).items()}
    show('wavlm b12 -> padded medium last',ix,c['w12'],c['p24']); show('wavlm b6 -> padded medium last',ix,c['w6'],c['p24'])
    for n,X,k in(('padded medium last',p24,'p24'),('padded medium b16',p16,'p16'),('wavlm b6',w6,'w6')): show(f'{n}: global -> per-speaker z',ix,c[k],cv(z(X),ix,6))
if part=='c':
    for n,X in(('padded medium last',fe(M+'_pad',24)),('wavlm b6',fe('wavlm-base-plus_raw',6))):
        r=[leak(X,i) for i in range(2)]; show(f'{n}: new speaker -> +new sentence',ix,np.stack([v[0] for v in r]),np.stack([v[1] for v in r]))
