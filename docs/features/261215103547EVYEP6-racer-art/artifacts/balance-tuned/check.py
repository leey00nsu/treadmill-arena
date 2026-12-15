"""python3 check.py BASE.csv PAIRED.csv HOLDOUT.csv > metrics.json"""
import csv, json, sys, statistics as st, math
from collections import Counter, defaultdict
tracks=['STANDARD','STEEP_INCLINE','HIGH_SPEED','BRAWL','SLIPPERY']
def read(path,blocks):
    races=[]; lanes=Counter(); seeds={}; cells=set()
    with open(path) as src:
        for row in csv.DictReader(src):
            t=row['track']; n=10 if t=='BRAWL' else 8
            b,i,k=[int(row[x]) for x in ['block','rotation','seed']]
            assert 0<=b<blocks and 0<=i<12 and t in tracks
            assert seeds.setdefault((b,i),k)==k
            assert (t,k) not in cells and row['status']=='ok'
            cells.add((t,k))
            ids=row['lane_ids'].split('|'); rank=row['ranking'].split('|')
            assert len(set(ids))==len(ids)==len(rank)==n and set(ids)==set(rank)
            for j,x in enumerate(ids): lanes[t,j,x]+=1
            tick=int(row['end_tick'])
            assert 0<tick<=5400
            races.append((t,b,k,ids,rank,tick))
    assert len(races)==blocks*60 and len(set(seeds.values()))==blocks*12
    assert len(lanes)==504 and set(lanes.values())=={blocks}
    return sorted(races)
def summarize(rows):
    result={}
    for track in ['ALL']+tracks:
        bins=defaultdict(lambda:defaultdict(list)); times=[]
        for t,b,k,ids,rank,tick in rows:
            if track!='ALL' and t!=track:continue
            times.append(tick/60)
            for j,x in enumerate(rank):bins[x][b].append([30,20,15,10,0,0,0,0,0,0][j])
        stats={}
        for x,by in bins.items():
            assert len(set(map(len,by.values())))==1
            amounts=sum(by.values(),[])
            assert len(amounts)==len(times)*(42 if track=='ALL' else 10 if track=='BRAWL' else 8)//(60 if track=='ALL' else 12)
            rates=[100*y.count(30)/len(y) for y in by.values()]
            ps=[st.mean(y) for y in by.values()]
            stats[x]=[st.mean(rates),st.mean(ps),st.stdev(rates)/math.sqrt(len(by)),st.stdev(ps)/math.sqrt(len(by)),len(amounts),sum(amounts)]
        assert len(stats)==12 and sum(s[5] for s in stats.values())==75*len(times)
        result[track]=dict(stats=stats,clock=[st.mean(min(60,v)+max(0,v-60)/3 for v in times),st.mean(times),sum(v>60 for v in times)*100/len(times),times.count(90)*100/len(times)])
    return result
a,b,c=[read(p,n) for p,n in zip(sys.argv[1:],[200,200,50])]
assert [r[:4] for r in a]==[r[:4] for r in b]
assert not {r[2] for r in a}.intersection(r[2] for r in c)
json.dump(list(map(summarize,[a,b,c])),sys.stdout,allow_nan=False)
