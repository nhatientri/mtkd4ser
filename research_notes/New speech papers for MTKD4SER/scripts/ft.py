"""X10: fine-tune small students on the same bilingual clips. usage: ft.py arm fold seed epochs"""
import sys; sys.path.insert(0,'/tmp/claude-0/s/429788501191/scratchpad/exp')
from common import *
import torch, torch.nn as nn, torch.nn.functional as F, time, os
torch.set_num_threads(1); arm,fold,seed,EP=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]),int(sys.argv[4]); LIM=int(sys.argv[5]) if len(sys.argv)>5 else 0
if not LIM and os.path.exists(S+f"feat/ft_{arm}_{fold}_{seed}.npz"): sys.exit("already done")
from transformers import WhisperModel, WhisperFeatureExtractor, HubertModel, SEWModel
fr,en=IX['cafe'],IX['crema_d']; gf,ge=groups(fr,6),groups(en,6); te=np.concatenate([fr[gf==fold],en[ge==fold]])
es=np.random.default_rng(fold).choice(sorted(set(spk[en[ge!=fold]])),12,replace=False); tr=np.concatenate([fr[gf!=fold],en[np.isin(spk[en],es)]]); assert not set(spk[tr])&set(spk[te])
if LIM: tr,te=tr[::LIM],te[::LIM]
torch.manual_seed(seed); np.random.seed(seed); rng=np.random.default_rng(seed); t0=time.time(); wh=arm.startswith('whisper')
if wh:
    m=WhisperModel.from_pretrained(S+'models/'+arm).encoder; fe=WhisperFeatureExtractor.from_pretrained(S+'models/'+arm); d=m.config.d_model
    for p in list(m.conv1.parameters())+list(m.conv2.parameters())+list(m.embed_positions.parameters()): p.requires_grad=False
else:
    m=(HubertModel if arm=='distilhubert' else SEWModel).from_pretrained(S+'models/'+arm); d=m.config.hidden_size
    for p in m.feature_extractor.parameters(): p.requires_grad=False
C={}
with torch.no_grad():                           # frozen front ends, computed once per clip
    for i in np.concatenate([tr,te]):
        x=clips[i]['x']
        if wh:
            T=2*int(np.ceil(len(x)/320)); h=F.gelu(m.conv1(fe(x,sampling_rate=16000,return_tensors='pt').input_features[:,:,:T])); C[i]=F.gelu(m.conv2(h))[0].T.clone()
        else: C[i]=m.feature_extractor(torch.from_numpy(x)[None])[0].T.clone()
proj,cls=nn.Linear(d,256),nn.Linear(256,4)     # same head for every arm
def fw(b):
    L=[len(C[i]) for i in b]; H=torch.zeros(len(b),max(L),C[b[0]].shape[1]); mk=torch.zeros(len(b),max(L),dtype=torch.bool)
    for j,i in enumerate(b): H[j,:L[j]]=C[i]; mk[j,:L[j]]=1
    if wh:
        h=F.dropout(H+m.embed_positions.weight[:H.shape[1]],m.config.dropout,m.training); am=None
        if not mk.all(): am=torch.zeros(len(b),1,H.shape[1],H.shape[1]).masked_fill(mk[:,None,None]==0,torch.finfo(torch.float32).min)
        for l in m.layers: h=l(h,am,None)[0]
        h=m.layer_norm(h)
    elif arm=='distilhubert': h=m._mask_hidden_states(m.feature_projection(H),attention_mask=mk); h=m.encoder(h,attention_mask=mk).last_hidden_state
    else:
        h=m.layer_norm(H)
        if m.project_features: h=m.feature_projection(h) if hasattr(m,'feature_projection') else h
        h=m._mask_hidden_states(m.feature_dropout(h),attention_mask=mk); h=m.encoder(h,attention_mask=mk).last_hidden_state
    w=mk[:,:h.shape[1],None].float(); return cls(proj((h*w).sum(1)/w.sum(1)))
par=[p for q in(m,proj,cls) for p in q.parameters() if p.requires_grad]; st=EP*(len(tr)//8); o=torch.optim.AdamW(par,5e-5,weight_decay=.01)
sch=torch.optim.lr_scheduler.LambdaLR(o,lambda s:min((s+1)/(.1*st+1),max(0,(st-s)/(.9*st)))); print(arm,fold,'train',len(tr),'params %.1fM'%(sum(p.numel() for p in par)/1e6),'setup',round(time.time()-t0),flush=True)
for e in range(EP):
    m.train(); p=rng.permutation(tr); tot=0
    for k in range(len(tr)//8):
        b=p[8*k:8*k+8]; L=F.cross_entropy(fw(b),torch.from_numpy(y[b])); o.zero_grad(); L.backward(); nn.utils.clip_grad_norm_(par,1.); o.step(); sch.step(); tot+=L.item()
    m.eval()
    with torch.no_grad(): pr=np.array([fw([i]).argmax(1).item() for i in te])
    ok=pr==y[te]; print(arm,fold,'epoch',e+1,'loss %.3f'%(tot/(len(tr)//8)),'FR acc %.1f EN acc %.1f'%tuple(100*ok[q].mean() for q in(ds[te]=='cafe',ds[te]!='cafe')),round(time.time()-t0),'s',flush=True)
if not LIM: np.savez(S+f'feat/ft_{arm}_{fold}_{seed}.npz',te=te,pred=pr)
