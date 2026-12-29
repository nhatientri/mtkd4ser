import numpy as np, pickle, glob, warnings; warnings.filterwarnings('ignore')
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import LogisticRegression
S='/tmp/claude-0/s/429788501191/scratchpad/exp/'
clips=[{k:v for k,v in c.items() if k!='x'} for c in pickle.load(open(S+'clips.pkl','rb')) if c['ds']=='cafe']; N=len(clips)
ds=np.array([c['ds'] for c in clips]); y=np.array([c['y'] for c in clips]); spk=np.array([c['spk'] for c in clips]); text=np.array([c['text'] for c in clips])
def feats(name):
    fs=sorted(f for f in glob.glob(S+f'feat/{name}_?.npz')); assert len(fs)==4,(name,fs); out=None
    for f in fs:
        z=np.load(f); P=z['P']
        if out is None: out=np.full((N,)+P.shape[1:],np.nan,'float32')
        out[z['idx']]=P
    return out
def fit(X,Y,C=.1):
    s=StandardScaler().fit(X); m=LogisticRegression(C=C,max_iter=2000).fit(s.transform(X),Y); return lambda Z:m.decision_function(s.transform(Z))
def groups(ix,k,seed=0):                       # speaker folds; CaFE gets 6 folds of 2 speakers
    sp=np.random.default_rng(seed).permutation(sorted(set(spk[ix]))); g={s:i%k for i,s in enumerate(sp)}
    return np.array([g[s] for s in spk[ix]])
def counts(ix,ok):                              # ok: (n,) or (repeats,n) correctness
    ok=np.atleast_2d(ok).mean(0); u=sorted(set(spk[ix])); H=np.zeros((len(u),4)); T=np.zeros((len(u),4))
    for j,s in enumerate(u):
        for c in range(4):
            m=(spk[ix]==s)&(y[ix]==c); H[j,c]=ok[m].sum(); T[j,c]=m.sum()
    return H,T
def ur(H,T,w=None):
    if w is None: return 100*(H.sum(0)/T.sum(0)).mean()
    return 100*((w@H)/np.maximum(w@T,1e-9)).mean(1)
def compare(ix,a,b,B=5000):                      # b - a, paired over speakers
    Ha,T=counts(ix,a); Hb,_=counts(ix,b); n=len(T); w=np.random.default_rng(1).multinomial(n,[1/n]*n,B).astype(float)
    w=w[((w@T)>0).all(1)]; d=ur(Hb,T,w)-ur(Ha,T,w); return ur(Ha,T),ur(Hb,T),ur(Hb,T)-ur(Ha,T),np.percentile(d,2.5),np.percentile(d,97.5)
def show(t,ix,a,b): r=compare(ix,a,b); print(f'{t:58s} {r[0]:5.1f} -> {r[1]:5.1f}  {r[2]:+5.1f} [{r[3]:+.1f}, {r[4]:+.1f}]',flush=True)
def cv(X,ix,k,C=.1):
    g=groups(ix,k); ok=np.zeros(len(ix))
    for f in range(k): ok[g==f]=fit(X[ix[g!=f]],y[ix[g!=f]],C)(X[ix[g==f]]).argmax(1)==y[ix[g==f]]
    return ok
IX={'cafe':np.arange(N)}
