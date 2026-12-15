import {fixture,until} from "./scripts/runtime/verify-direct.mjs";
import {shift} from "./scripts/runtime/verify-recovery.mjs";
import {setTimeout as sleep} from "node:timers/promises";
import {createRequire} from "node:module";
const {chromium}=createRequire(import.meta.url)(process.env.RUNTIME_TEST_PLAYWRIGHT);
const paths=["/","/arena","/api/races/current"];
const delayed=process.env.DELAY_PUBLIC==="1";
for(const mode of (delayed?["b"]:["a","b"]))for(let i=1;i<=(delayed?1:3);i++){
 const lab=fixture(), samples=[], events=[],pending=[],resources=[];
 let start,browser,timer,closed,first,synced,done=false;
 const now=()=>Math.round(performance.now()-start);
 const current=async()=> (await fetch(lab.proxy+paths[2])).json();
 const mon=new AbortController();
 async function observe(){
  while(!done){
   const ctrl=new AbortController();
   const deadline=setTimeout(()=>ctrl.abort(),4500);
   try{
    const r=await fetch(lab.proxy+"/api/races/events",{signal:AbortSignal.any([mon.signal,ctrl.signal]),headers:{accept:"text/event-stream",referer:lab.proxy+"/arena"}});
    events.push([now(),r.status]);let buf="";
    for await(const c of r.body.pipeThrough(new TextDecoderStream())){
     const parts=(buf+c).split("\n\n");buf=parts.pop();
     for(const frame of parts){
      const type=/^event: *(\S+)/m.exec(frame)?.[1];
      if(!["handoff","race"].includes(type))continue;
      const j=JSON.parse(/^data: *(.+)$/m.exec(frame)[1]);clearTimeout(deadline);
      if(closed!==undefined)first??=now()-closed;
      const row=[now(),type,j.status,j.runtime?.phase];
      if(events.at(-1)?.slice(1).join()!==row.slice(1).join())events.push(row);
      if(type==="race"&&closed!==undefined&&!synced&&j.roundNumber===3){
       const s=await current();
       if(j.raceId===s.raceId&&j.runtime.version===s.runtime.version)synced=row[0]-closed;
      }
     }
    }
   }catch(e){if(!done)events.push([now(),e.name,ctrl.signal.aborted])}
   finally{clearTimeout(deadline);ctrl.abort()}
   if(done)return;
   closed??=now();events.push([now(),"close"]);await sleep(1200);
  }
 }
 try{
  await lab.start();const a=await lab.boot("a");await lab.serve(a);
  const phase=st=>until(st,async()=>{const c=await current();return c.status===st&&c},40000);
  const one=await phase("BETTING");
  browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader","--disable-background-networking","--no-first-run"]});
  const tabs=await Promise.all(paths.slice(0,2).map(async path=>{
   const page=await browser.newPage({viewport:{width:1024,height:768}});
   const stat={path,docs:0,streams:0};
   await page.route("**/*",r=>new URL(r.request().url()).origin===lab.proxy?r.continue():r.abort());
   page.on("request",r=>{if(r.isNavigationRequest())stat.docs++;if(r.url().endsWith("/api/races/events"))stat.streams++});
   await page.goto(lab.proxy+path,{waitUntil:"domcontentloaded"});return stat;
  }));
  start=performance.now();const observing=observe();
  const closeBet=()=>lab.db.query("update races set created_at=now()-interval '60 seconds',betting_ends_at=now() where status='BETTING'");
  await closeBet();await phase("RACING");await shift(lab,one.raceId,1);await phase("RESULT");
  await shift(lab,one.raceId,18);const two=await phase("BETTING");
  const b=await lab.boot(mode);
  await until("drain",async()=>(await current()).runtime.phase==="DRAINING");
  await closeBet();await phase("RACING");await shift(lab,two.raceId,1);await phase("RESULT");
  const sample=async path=>{
   const t=now();try{const r=await fetch(lab.proxy+path,{cache:"no-store",signal:AbortSignal.timeout(4500)});
    samples.push([t,path,r.status,(await r.text()).length,now()-t])
   }catch(e){samples.push([t,path,e.name])}
  };
  const tick=()=>paths.forEach(p=>pending.push(sample(p)));tick();timer=setInterval(tick,1000);
  const stat=async id=>resources.push([now(),await lab.docker("stats","--no-stream","--format","{{.CPUPerc}} {{.MemUsage}}",id)]);
  await stat(a.id);
  await until("ready",async()=>{try{return (await fetch(b.origin+"/api/runtime/ready",{signal:AbortSignal.timeout(1800)})).ok}catch{return false}},45000);
  await sleep(5000);if(delayed){lab.blocked=true;setTimeout(()=>lab.blocked=false,5500)}lab.direct=b.origin;const routed=now();
  await lab.docker("stop","-t","15",a.id);
  await until("sync",()=>synced,90000);await sleep(4000);await stat(b.id);
  clearInterval(timer);await Promise.all(pending);
  const [window]=await lab.rows("select extract(epoch from betting_ends_at-created_at)*1000,created_at>=public_confirmed_at from races cross join runtime_deployment where round_number=3 and public_confirmed_at is not null order by generation desc limit 1");
  done=true;mon.abort();await observing;
  console.log(JSON.stringify({mode,i,routed,closed,first,synced,window,tabs,resources,events,samples}));
 }finally{done=true;mon.abort();clearInterval(timer);await browser?.close();await lab.close()}
}
