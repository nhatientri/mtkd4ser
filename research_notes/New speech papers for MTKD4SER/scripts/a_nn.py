import sys; sys.path.insert(0,'/tmp/claude-0/s/429788501191/scratchpad/exp')
from common import *
import torch, torch.nn as nn, torch.nn.functional as F
from joblib import Parallel,delayed
W=sys.argv[1]; SEEDS=3
def tt(a): return torch.from_numpy(np.asarray(a))
def supcon(z,l,tau=.1):
    s=z@z.T/tau; I=torch.eye(len(z),dtype=bool); s=s.masked_fill(I,-1e9); lp=s-s.logsumexp(1,keepdim=True); P=(l[:,None]==l[None])&~I
    return -(lp.masked_fill(~P,0).sum(1)/P.sum(1).clamp_min(1)).mean()
class Head(nn.Module):
    def __init__(s,d): super().__init__(); s.a=nn.Linear(d,256); s.b=nn.Linear(256,128); s.c=nn.Linear(128,4); s.p=nn.Dropout(.2)
    def forward(s,x): z=s.b(F.relu(s.a(s.p(x)))); return s.c(F.relu(z)),F.normalize(z,dim=1)
def x5(f,seed,lam):
    torch.set_num_threads(1); X=M; fr,en=IX['cafe'],IX['crema_d']; gf,ge=groups(fr,6),groups(en,6); a,b=fr[gf!=f],en[ge!=f]; tr=np.concatenate([a,b])
    sc=StandardScaler().fit(X[tr]); torch.manual_seed(seed); rng=np.random.default_rng(seed); h=Head(X.shape[1]); st=600
    o=torch.optim.AdamW(h.parameters(),1e-3,weight_decay=1e-2); sch=torch.optim.lr_scheduler.OneCycleLR(o,1e-3,st)
    for _ in range(st):                          # 2 languages x 4 emotions x 4 clips, same draws for both arms
        ix=np.concatenate([rng.choice(p[y[p]==c],4) for p in(a,b) for c in range(4)]); q,z=h(tt(sc.transform(X[ix])).float()); l=tt(y[ix])
        L=F.cross_entropy(q,l)+(lam*supcon(z,l) if lam else 0); o.zero_grad(); L.backward(); o.step(); sch.step()
    h.eval()
    with torch.no_grad(): P=[h(tt(sc.transform(X[t])).float())[0].argmax(1).numpy()==y[t] for t in(fr[gf==f],en[ge==f])]
    return P
def x6(d,f,seed,att):
    torch.set_num_threads(1); ix=IX[d]; g=groups(ix,K[d]); tr,te=ix[g!=f],ix[g==f]; torch.manual_seed(seed); rng=np.random.default_rng(seed); D=1024
    mu=np.concatenate([FR[i].astype('float32') for i in tr]); m,s=tt(mu.mean(0)),tt(mu.std(0)+1e-3); del mu
    V=nn.Linear(D,64); u=nn.Linear(64,1); nn.init.zeros_(u.weight); nn.init.zeros_(u.bias); bn=nn.BatchNorm1d(2*D,affine=False); c=nn.Linear(2*D,4); dp=nn.Dropout(.2)
    par=list(c.parameters())+(list(V.parameters())+list(u.parameters()) if att else [])
    def fw(b,train):
        L=[len(FR[i]) for i in b]; H=torch.zeros(len(b),max(L),D); mk=torch.zeros(len(b),max(L),dtype=bool)
        for j,i in enumerate(b): H[j,:L[j]]=(tt(FR[i].astype('float32'))-m)/s; mk[j,:L[j]]=1
        e=(u(torch.tanh(V(H)))[...,0] if att else torch.zeros(H.shape[:2])).masked_fill(~mk,-1e9); w=e.softmax(1)[...,None]
        mean=(w*H).sum(1); sd=((w*(H-mean[:,None])**2).sum(1)+1e-5).sqrt(); return c(dp(bn(torch.cat([mean,sd],1))) if train else bn(torch.cat([mean,sd],1)))
    ep=20 if d=='cafe' else 8; st=ep*(len(tr)//32); o=torch.optim.AdamW(par,1e-3,weight_decay=1e-2); sch=torch.optim.lr_scheduler.OneCycleLR(o,1e-3,st)
    for _ in range(ep):
        p=rng.permutation(tr)
        for k in range(len(tr)//32): b=p[32*k:32*k+32]; L=F.cross_entropy(fw(b,1),tt(y[b])); o.zero_grad(); L.backward(); o.step(); sch.step()
    bn.eval()
    with torch.no_grad(): return np.concatenate([fw(te[k:k+32],0).argmax(1).numpy() for k in range(0,len(te),32)])==y[te]
def oof(X,ix):
    g=groups(ix,5,7); o=np.zeros((len(ix),4))
    for f in range(5): o[g==f]=fit(X[ix[g!=f]],y[ix[g!=f]])(X[ix[g==f]])
    return o
def x8(f,seed,arm):
    torch.set_num_threads(1); fr,en=IX['cafe'],IX['crema_d']; gf,ge=groups(fr,6),groups(en,6); a,b=fr[gf!=f],en[ge!=f]; tr=np.concatenate([a,b]); lam,T=.25,5.
    if arm=='labels': Z=np.zeros((len(tr),4)); lam=0
    elif arm=='insample': Z=np.concatenate([fit(M[p],y[p])(M[p]) for p in(a,b)])
    else:
        P=[]
        for p in(a,b):
            z=oof(M,p)
            if arm=='oofcal':
                g=np.geomspace(.3,20,60); nll=[-(z/t-np.log(np.exp(z/t).sum(1,keepdims=True)))[np.arange(len(p)),y[p]].mean() for t in g]; z=z/g[int(np.argmin(nll))]
            P.append(z)
        Z=np.concatenate(P)
        if arm=='oofcal': lam,T=.5,1.
    sc=StandardScaler().fit(B[tr]); Xt=tt(sc.transform(B[tr])).float(); Zt=tt(Z).float(); Y=tt(y[tr]); torch.manual_seed(seed); rng=np.random.default_rng(seed)
    h=nn.Sequential(nn.Dropout(.2),nn.Linear(B.shape[1],256),nn.ReLU(),nn.Dropout(.2),nn.Linear(256,4)); ep=15; st=ep*(len(tr)//32); o=torch.optim.AdamW(h.parameters(),1e-3,weight_decay=1e-2); sch=torch.optim.lr_scheduler.OneCycleLR(o,1e-3,st)
    for _ in range(ep):
        p=rng.permutation(len(tr))
        for k in range(len(tr)//32):
            i=tt(p[32*k:32*k+32]); q=h(Xt[i]); L=(1-lam)*F.cross_entropy(q,Y[i])+lam*T*T*F.kl_div(F.log_softmax(q/T,1),F.softmax(Zt[i]/T,1),reduction='batchmean'); o.zero_grad(); L.backward(); o.step(); sch.step()
    h.eval()
    with torch.no_grad(): return [h(tt(sc.transform(B[t])).float()).argmax(1).numpy()==y[t] for t in(fr[gf==f],en[ge==f])]
def two(fn,arms):
    jobs=[(f,s,a) for a in arms for s in range(SEEDS) for f in range(6)]; R=Parallel(4)(delayed(fn)(*j) for j in jobs); fr,en=IX['cafe'],IX['crema_d']; gf,ge=groups(fr,6),groups(en,6)
    O={a:[np.zeros((SEEDS,len(fr))),np.zeros((SEEDS,len(en)))] for a in arms}
    for (f,s,a),(p,q) in zip(jobs,R): O[a][0][s,gf==f]=p; O[a][1][s,ge==f]=q
    return O,fr,en
if W=='x5':
    M=feats('whisper-medium_crop')[:,-1]; O,fr,en=two(x5,(0,.5,1.))
    for l in(.5,1.): show(f'X5 French: CE -> CE+SupCon (weight {l})',fr,O[0][0],O[l][0]); show(f'   English: CE -> CE+SupCon (weight {l})',en,O[0][1],O[l][1])
if W=='x8':
    M=feats('whisper-medium_crop')[:,-1]; B=feats('whisper-base_crop')[:,-1]; O,fr,en=two(x8,('labels','insample','oof','oofcal'))
    for a in('insample','oof','oofcal'): show(f'X8 French: labels -> {a}',fr,O['labels'][0],O[a][0]); show(f'   English: labels -> {a}',en,O['labels'][1],O[a][1])
    for d in('cafe','crema_d'): print('   teacher UR',d,round(ur(*counts(IX[d],cv(M,IX[d],6))),1),' student-feature linear probe',round(ur(*counts(IX[d],cv(B,IX[d],6))),1))
if W=='x6':
    FR={}
    for f in glob.glob(S+'feat/whisper-medium_crop_frames_?.pkl'): FR.update({i:v for i,v in pickle.load(open(f,'rb')).items() if ds[i]in('cafe','crema_d')})
    for d in('cafe','crema_d'):
        sd=range(SEEDS if d=='cafe' else 1); J=[(d,f,s,a) for a in(0,1) for s in sd for f in range(K[d])]; g=groups(IX[d],K[d]); O=np.zeros((2,len(sd),len(IX[d])))
        for (dd,f,s,a),p in zip(J,Parallel(4,require='sharedmem')(delayed(x6)(*j) for j in J)): O[a,s,g==f]=p
        show(f'X6 {d}: mean+std -> attentive statistics',IX[d],O[0],O[1])
