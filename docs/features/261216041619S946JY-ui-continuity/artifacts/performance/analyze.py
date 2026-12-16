import json,sys,statistics
from collections import defaultdict
groups=defaultdict(list)
for line in open(sys.argv[1]):
    row=json.loads(line)
    frames=[boxes for time,boxes in row['frames']]
    missing=not frames or any(None in boxes for boxes in frames)
    delta=max((max(v)-min(v) for i in range(4) for j in range(4) if (v:=[boxes[i][j] for boxes in frames if boxes[i]])),default=0)
    groups[row['width'],row['entry']].append((missing,delta,row['canvas']))
for key,rows in groups.items():
    ds=[x[1] for x in rows]
    print(key,len(rows),'missing',sum(x[0] for x in rows),'canvas',sum(x[2] for x in rows),'observed px min/median/max', min(ds),statistics.median(ds),max(ds))
