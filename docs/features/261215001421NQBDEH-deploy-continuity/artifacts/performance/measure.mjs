import {fixture,until} from "./scripts/runtime/verify-direct.mjs";
import {stream} from "./scripts/runtime/verify-stream.mjs";
import {shift} from "./scripts/runtime/verify-recovery.mjs";
import {setTimeout as sleep} from "node:timers/promises";
const paths=["/","/arena","/api/races/current"];
for(let i=1;i<=3;i++){
 const lab=fixture();let feed,timer;const pending=[],samples=[];let start;
 try{
  await lab.start(); const a=await lab.boot("a");await lab.serve(a);
  const now=()=>Math.round(performance.now()-start);
  const current=async()=> (await fetch(lab.proxy+paths[2])).json();
  const one=await until("betting",async()=>{const c=await current();return c.status==="BETTING"&&c});
  feed=await stream(lab.proxy);
  for(const path of paths)await (await fetch(lab.proxy+path)).arrayBuffer();
  const b=await lab.boot("b");
  await feed.wait("race",r=>r.runtime.phase==="DRAINING");
  await lab.db.query("update races set created_at=now()-interval '60 seconds',betting_ends_at=now() where status='BETTING'");
  await feed.wait("race",r=>r.status==="RACING");
  await shift(lab,one.raceId,1);
  await feed.wait("race",r=>r.status==="RESULT");
  start=performance.now();
  const sample=async(path,t,origin)=>{
   try{const res=await fetch(origin+path,{headers:{"Cache-Control":"no-cache"},signal:AbortSignal.timeout(4500),redirect:"manual"});
    const text=await res.text();
    samples.push([t,path,res.status,text.length,now()-t,path===paths[2]&&res.ok?JSON.parse(text).status:null])
   }catch(e){samples.push([t,path,e.name,0,now()-t])}
  };
  const tick=()=>{const t=now();for(const path of paths)pending.push(sample(path,t,lab.proxy))};
  timer=setInterval(tick,1000);tick();
  await feed.wait("race",r=>r.runtime.phase==="SWITCHING",30000);const switching=now();
  const ready=await until("ready",async()=>{try{return (await fetch(b.origin+"/api/runtime/ready",{signal:AbortSignal.timeout(1800)})).ok}catch{return false}});
  const active=now();await sleep(5000);lab.direct=b.origin;
  const routed=now();feed.close();const stop=lab.docker("stop","-t","15",a.id);
  const [[windowMs,elapsed]]=await until("next",async()=>{const rows=await lab.rows("select extract(epoch from betting_ends_at-created_at)*1000,extract(epoch from now()-created_at)*1000 from races where round_number=2");return rows.length&&rows},75000);
  feed=await stream(lab.proxy);await feed.wait("race",r=>r.roundNumber===2);
  await sleep(Math.max(0,15000-Number(elapsed)));clearInterval(timer);await stop;await Promise.all(pending);
  console.log(JSON.stringify({i,switching,active,routed,ready,windowMs,elapsed,samples:samples.sort((a,b)=>a[0]-b[0])}));
 }finally{clearInterval(timer);feed?.close();await lab.close()}
}
