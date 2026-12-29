import sys; sys.path.insert(0,'/tmp/claude-0/s/429788501191/scratchpad/exp'); sys.argv=['x','none']
src=open('/tmp/claude-0/s/429788501191/scratchpad/exp/a_linear.py').read().split("if W=='x1x7'")[0]; exec(src)
for m,l in(('wavlm-base-plus_raw',6),('wavlm-base-plus_raw',12),('whisper-small_crop',8)):
    X=feats(m)[:,l]; r=[leak(X,'oreau',5,5,i) for i in range(3)]; show(f'Oreau {m} b{l}: new speaker -> +new sentence',IX['oreau'],np.stack([v[0] for v in r]),np.stack([v[1] for v in r]))
