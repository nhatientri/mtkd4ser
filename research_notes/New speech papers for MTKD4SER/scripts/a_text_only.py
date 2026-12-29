# Text-only lookup: majority emotion of the same sentence among OTHER speakers; unseen sentence -> neutral. No audio used.
import pickle; from collections import Counter,defaultdict; from sklearn.metrics import recall_score
c=pickle.load(open('/tmp/claude-0/s/429788501191/scratchpad/exp/clips.pkl','rb'))
for ds in('oreau','cafe','ravdess','crema_d'):
    R=[r for r in c if r['ds']==ds]; p=[]; by=defaultdict(set)
    for r in R:
        n=Counter(q['y'] for q in R if q['text']==r['text'] and q['spk']!=r['spk']); p.append(n.most_common(1)[0][0] if n else 2); by[r['text']].add(r['y'])
    print(ds,'text-only UR %.1f'%(100*recall_score([r['y'] for r in R],p,average='macro')),'sentences',len(by),'with one emotion only',sum(len(v)==1 for v in by.values()))
