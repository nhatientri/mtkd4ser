import sys; sys.path.insert(0,'/tmp/claude-0/s/429788501191/scratchpad/exp')
from common import *
R={}
for a in('whisper-base','distilhubert','sew-tiny'):
    p=np.full(N,-1)
    for f in range(6):
        z=np.load(S+f'feat/ft_{a}_{f}_0.npz'); assert (p[z['te']]==-1).all(); p[z['te']]=z['pred']
    R[a]=p
for d in('cafe','crema_d'): assert all((R[a][IX[d]]>=0).all() for a in R)
def go(t,a,b):
    o=[]
    for d in('cafe','crema_d'):
        ix=IX[d]; A,Bb=R[a][ix]==y[ix],R[b][ix]==y[ix]; show(f'{t} {d}: {a} -> {b}',ix,A,Bb)
        Ha,T=counts(ix,A); Hb,_=counts(ix,Bb); n=len(T); w=np.random.default_rng(1 if d=='cafe' else 2).multinomial(n,[1/n]*n,5000).astype(float); o.append((ur(Hb,T)-ur(Ha,T),ur(Hb,T,w)-ur(Ha,T,w)))
        fo=[]; g=groups(ix,6)
        for f in range(6): q=g==f; fo.append(ur(*counts(ix[q],Bb[q]))-ur(*counts(ix[q],A[q])))
        print('    fold gaps',' '.join(f'{v:+.1f}' for v in fo))
    m=(o[0][0]+o[1][0])/2; b=(o[0][1]+o[1][1])/2; print(f'{t} language mean {m:+.1f} [{np.percentile(b,2.5):+.1f}, {np.percentile(b,97.5):+.1f}]')
go('X10','distilhubert','whisper-base'); go('X10 explor.','distilhubert','sew-tiny')
