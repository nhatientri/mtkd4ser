import sys, pickle, numpy as np, torch, time
torch.set_num_threads(1); shard,n=int(sys.argv[1]),int(sys.argv[2]); jobs=sys.argv[3:]
from transformers import WhisperModel, WhisperFeatureExtractor, WavLMModel, HubertModel
S='/tmp/claude-0/s/429788501191/scratchpad/exp/'; clips=pickle.load(open(S+'clips.pkl','rb'))
def crop_encode(enc, mel):                      # same as WhisperEncoder.forward, with positions cut to the clip
    h=torch.nn.functional.gelu(enc.conv1(mel)); h=torch.nn.functional.gelu(enc.conv2(h)).permute(0,2,1)
    h=h+enc.embed_positions.weight[:h.shape[1]]; hs=[h]
    for l in enc.layers: h=l(h,None,None)[0]; hs.append(h)
    hs[-1]=enc.layer_norm(h); return hs
def pool(h): return torch.cat([h.mean(0),h.std(0,unbiased=False)]).numpy()
for job in jobs:
    name,mode,only=job.split(':'); idx=[i for i,c in enumerate(clips) if only=='all' or c['ds'] in only.split('+')][shard::n]
    whisper=name.startswith('whisper'); t0=time.time()
    if whisper:
        m=WhisperModel.from_pretrained(S+'models/'+name,torch_dtype=torch.float32).encoder.eval(); fe=WhisperFeatureExtractor.from_pretrained(S+'models/'+name)
    else: m=(WavLMModel if 'wavlm' in name else HubertModel).from_pretrained(S+'models/'+name).eval()
    P,F=[],{}
    with torch.inference_mode():
        for k,i in enumerate(idx):
            x=clips[i]['x']; T=max(1,int(np.ceil(len(x)/320)))
            if whisper:
                mel=fe(x,sampling_rate=16000,return_tensors='pt',padding='max_length').input_features
                hs=crop_encode(m, mel if mode=='pad' else mel[:,:,:2*T])
                hs=[h[0,:T] for h in hs]
            else: hs=[h[0] for h in m(torch.from_numpy(x)[None],output_hidden_states=True).hidden_states]
            P.append(np.stack([pool(h) for h in hs]))
            if name=='whisper-medium' and mode=='crop': F[i]=hs[-1].numpy().astype('float16')
            if k==0 and mode=='pad' and shard==0:
                ref=m(mel).last_hidden_state[0,:T]; print('check vs HF',float((ref-hs[-1]).abs().max()),flush=True)
    np.savez(S+f'feat/{name}_{mode}_{shard}.npz',idx=idx,P=np.stack(P).astype('float32'))
    if F: pickle.dump(F,open(S+f'feat/{name}_{mode}_frames_{shard}.pkl','wb'))
    print(shard,job,len(idx),round(time.time()-t0),'s',flush=True)
