"""python3 check.py ../balance-tuned/paired.csv paired.csv ../balance-tuned/holdout.csv holdout.csv"""
import csv, json, sys, statistics as st
from collections import Counter, defaultdict
tracks=['STANDARD','STEEP_INCLINE','HIGH_SPEED','BRAWL','SLIPPERY']
def read(path,blocks,cap):
    races={}; exposure=Counter(); seeds={}
    with open(path) as src:
        for r in csv.DictReader(src):
            t=r['track']; n=10 if t=='BRAWL' else 8
            b,i,k=[int(r[x]) for x in ['block','rotation','seed']]
            assert 0<=b<blocks and 0<=i<12 and t in tracks
            assert seeds.setdefault((b,i),k)==k and r['status']=='ok'
            ids=r['lane_ids'].split('|'); rank=r['ranking'].split('|')
            assert len(set(ids))==len(ids)==len(rank)==n and set(ids)==set(rank)
            for j,x in enumerate(ids): exposure[t,j,x]+=1
            tick=int(r['end_tick']); survivors=int(r['survivors'])
            assert 0<tick<=cap and (tick==cap or survivors<=1)
            out=[None if x=='-' else int(x) for x in r['elimination_ticks_by_rank'].split('|')]
            assert len(out)==n and survivors==out.count(None)
            assert all(x==None or 0<x<=tick for x in out)
            key=(t,b,i,k,tuple(ids))
            assert key not in races
            races[key]=(tick,survivors,rank,dict(zip(rank,out)))
    assert len(races)==blocks*60 and len(set(seeds.values()))==blocks*12
    assert len(exposure)==504 and set(exposure.values())=={blocks}
    return races
def metrics(rows,rate,cap):
    result={}
    for track in ['ALL']+tracks:
        bins=defaultdict(list); seconds=[]; extra=[]; forced=zero=atcap=one=0
        for key,(tick,survivors,rank,_) in rows.items():
            if track!='ALL' and key[0]!=track:continue
            secs=min(tick,3600)/60+max(0,tick-3600)/(60*rate)
            seconds.append(secs)
            if tick>3600:extra.append(secs-60)
            forced+=survivors>1
            zero+=survivors==0
            atcap+=tick==cap
            one+=tick==cap and survivors==1
            for j,x in enumerate(rank):bins[x].append([30,20,15,10,0,0,0,0,0,0][j])
        assert sum(sum(v) for v in bins.values())==75*len(seconds)
        assert len(bins)==12 and len(set(map(len,bins.values())))==1
        stats={x:[v.count(30)*100/len(v),st.mean(v)] for x,v in bins.items()}
        result[track]=dict(stats=stats,clock=[len(seconds),forced,100*(1-forced/len(seconds)),len(extra),st.mean(seconds),st.mean(extra),st.quantiles(seconds,n=100,method='inclusive')[94],max(seconds),atcap,one,zero])
    return result
def check(a,b,blocks):
    old,new=read(a,blocks,5400),read(b,blocks,10800)
    assert old.keys()==new.keys()
    for k,(tick,n,rank,ticks) in old.items():
        if tick<=3600:assert old[k]==new[k]
        else:
            assert new[k][0]>3600
            for x,v in ticks.items():
                w=new[k][3][x]
                assert (v if v and v<=3600 else None)==(w if w and w<=3600 else None)
    return [metrics(old,3,5400),metrics(new,2,10800)]
if __name__=='__main__':
    json.dump([check(*sys.argv[1:3],200),check(*sys.argv[3:5],50)],sys.stdout,allow_nan=False)
