import sys; sys.path.insert(0,'/tmp/claude-0/s/429788501191/scratchpad/exp')
from common import *
from sklearn.model_selection import StratifiedGroupKFold
from joblib import Parallel,delayed
W=sys.argv[1]
def bal_sub(pool,ref,rng):                       # subsample pool to ref's per-class counts
    return np.concatenate([rng.choice(pool[y[pool]==c],(y[ref]==c).sum(),replace=False) for c in range(4)])
def leak(X,d,ks,kt,rep):
    ix=IX[d]; rng=np.random.default_rng(rep); g=groups(ix,ks,rep) if d=='cafe' else np.zeros(len(ix),int); t=np.zeros(len(ix),int)
    if d!='cafe':
        for f,(_,q) in enumerate(StratifiedGroupKFold(ks,shuffle=True,random_state=rep).split(ix,y[ix],spk[ix])): g[q]=f
        for f,(_,q) in enumerate(StratifiedGroupKFold(kt,shuffle=True,random_state=rep).split(ix,y[ix],text[ix])): t[q]=f
    else: t=np.unique(text[ix],return_inverse=True)[1]
    a=np.zeros(len(ix)); b=a.copy()
    for f in range(ks):
        for s in range(t.max()+1):
            q=(g==f)&(t==s)
            if not q.any(): continue
            B=ix[(g!=f)&(t!=s)]; A=bal_sub(ix[g!=f],B,rng)
            a[q]=fit(X[A],y[A])(X[ix[q]]).argmax(1)==y[ix[q]]; b[q]=fit(X[B],y[B])(X[ix[q]]).argmax(1)==y[ix[q]]
    return a,b
if W=='x1x7':
    X=feats('whisper-medium_crop')[:,-1]
    for t,d,ks,kt,R in(('X1 Oreau: new speaker -> new speaker+sentence','oreau',5,5,8),('X7 CaFE: new speaker -> new speaker+sentence','cafe',6,6,8)):
        r=Parallel(4)(delayed(leak)(X,d,ks,kt,i) for i in range(R)); show(t,IX[d],np.stack([v[0] for v in r]),np.stack([v[1] for v in r]))
    show('   Oreau full-size speaker-disjoint (vs itself)',IX['oreau'],*[cv(X,IX['oreau'],5)]*2)
    for tr,te in(('cafe','oreau'),('oreau','cafe'),('crema_d','cafe'),('ravdess','cafe'),('cafe','crema_d')):
        ok=fit(X[IX[tr]],y[IX[tr]])(X[IX[te]]).argmax(1)==y[IX[te]]; H,T=counts(IX[te],ok); print(f'   train {tr} -> test {te}: UR {ur(H,T):.1f}')
if W=='x2':
    for m,lo,hi in(('wavlm-base-plus_raw',6,12),('whisper-medium_crop',16,24)):
        X=feats(m)
        for d in('cafe','ravdess','crema_d'):
            L=range(X.shape[1]) if d!='crema_d' else sorted({0,lo-2,lo,lo+2,hi-4,hi-2,hi})
            ok=dict(zip(L,Parallel(4)(delayed(cv)(X[:,l],IX[d],K[d]) for l in L)))
            show(f'X2 {m} {d}: block {hi} -> {lo}',IX[d],ok[hi],ok[lo]); print('   by block',' '.join(f'{l}:{ur(*counts(IX[d],o)):.0f}' for l,o in ok.items()),flush=True)
if W=='x3':
    for m in('whisper-base','whisper-small','whisper-medium'):
        show(f'X3 {m} CaFE: padded -> cropped',IX['cafe'],cv(feats(m+'_pad')[:,-1],IX['cafe'],6),cv(feats(m+'_crop')[:,-1],IX['cafe'],6))
if W=='x4':
    X=feats('whisper-medium_crop')[:,-1]; fr,en=IX['cafe'],np.concatenate([IX['crema_d'],IX['ravdess']]); gf,ge=groups(fr,6),groups(en,6)
    def one(f):
        o={}
        a,b=fr[gf!=f],en[ge!=f]; tf,te=fr[gf==f],en[ge==f]; tr=np.concatenate([a,b]); h=fit(X[tr],y[tr]); o['one']=(h(X[tf]),h(X[te]))
        sf,se=StandardScaler().fit(X[a]),StandardScaler().fit(X[b]); m=LogisticRegression(C=.1,max_iter=2000).fit(np.concatenate([sf.transform(X[a]),se.transform(X[b])]),y[tr])
        o['lang']=(m.decision_function(sf.transform(X[tf])),m.decision_function(se.transform(X[te]))); o['spec']=(fit(X[a],y[a])(X[tf]),fit(X[b],y[b])(X[te])); return o
    R=Parallel(4)(delayed(one)(f) for f in range(6)); ok={k:[np.zeros(len(fr)),np.zeros(len(en))] for k in R[0]}
    for f,o in enumerate(R):
        for k,(p,q) in o.items(): ok[k][0][gf==f]=p.argmax(1)==y[fr[gf==f]]; ok[k][1][ge==f]=q.argmax(1)==y[en[ge==f]]
    for i,(n,ix) in enumerate((('French',fr),('English',en))):
        show(f'X4 {n}: shared head, one scaler -> per language',ix,ok['one'][i],ok['lang'][i]); show(f'   {n}: shared head, one scaler -> separate heads',ix,ok['one'][i],ok['spec'][i])
if W=='x9':
    for m in('whisper-medium_crop','wavlm-base-plus_raw'):
        X=feats(m)[:,-1]
        for d in('cafe','oreau','ravdess','crema_d'):
            ix=IX[d]; base=cv(X,ix,K[d]); Z=X.copy()
            for s in set(spk[ix]): q=spk==s; Z[q]=(X[q]-X[q].mean(0))/(X[q].std(0)+1e-3)
            show(f'X9 {m} {d}: global -> per-speaker z-score',ix,base,cv(Z,ix,K[d]))
