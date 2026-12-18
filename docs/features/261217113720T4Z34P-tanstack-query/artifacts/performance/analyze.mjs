import fs from 'node:fs';const read=(s,k)=>fs.readFileSync(import.meta.dirname+'/'+s+'-'+k+'.jsonl','utf8').trim().split('\n').map(x=>JSON.parse(x))
const summary=a=>{const x=a.toSorted((a,b)=>a-b);return [x[(x.length-1)/2],x[0],x.at(-1)]}
for(const s of process.argv.slice(2)){
for(const k of ['pages','arena','trade']){
let samples=read(s,k).filter(x=>x.i||k==='trade').map(x=>{
let all=x.rows,live=all.filter(r=>r.path==='/api/races/events'),rows=all.filter(r=>/^\/(api\/|shop\/account)/.test(r.path)&&!/^\/api\/(replays|races\/(events|current))/.test(r.path))
let regular=rows.filter(r=>r.path==='/api/bets'&&r.t>=x.marks.close-59000&&r.t<x.marks.close)
let profile=rows.filter(r=>r.path==='/api/profile')
return {requests:rows.length,bytes:rows.reduce((a,r)=>a+(r.bytes||0),0),failed:rows.filter(r=>r.failed).length,httpErrors:rows.filter(r=>r.status>=400).length,missing:rows.filter(r=>r.bytes==null&&!r.failed).length,overlap:rows.filter(r=>r.overlap).length,profile:profile.length,events:live.length,starts:x.starts.length,max:Math.max(0,...x.starts.map(r=>r[1])),posts:rows.filter(r=>r.method==='POST').length,...(k==='pages'?{...x.marks,total:Object.values(x.marks).reduce((a,b)=>a+b)}:k==='arena'?{normal:regular.filter(r=>r.t<x.marks.close-10000).length,last:regular.filter(r=>r.t>=x.marks.close-10000).length,total:regular.length}:{})}
})
console.log(s,k,JSON.stringify(Object.fromEntries(Object.keys(samples[0]).map(key=>[key,summary(samples.map(x=>x[key]))]))))
}}
