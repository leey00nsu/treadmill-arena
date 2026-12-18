import {createRequire} from "node:module";import trade from "./trade.mjs";const {chromium}=createRequire(import.meta.url)(process.env.PW||"playwright")
const base='http://127.0.0.1:3502', wait=ms=>new Promise(r=>setTimeout(r,ms))
const tool=(p,c)=>p.evaluate(async c=>{const s=await fetch('/dev/tools').then(r=>r.json());if(!c)return s
if(c.action==='clock')Object.assign(c,{version:s.clock.version,raceId:s.raceId})
if(c.action==='points')c.scope=s.editor.scope
const r=await fetch('/dev/tools',{method:'POST',headers:{'content-type':'application/json','X-Arena-CSRF':s.csrf},body:JSON.stringify({...c,requestId:crypto.randomUUID()})})
if(!r.ok)throw Error(r.status+':'+(await r.json()).error)},c)
const current=()=>fetch(base+'/api/races/current').then(r=>r.json())
async function next(p){
let old=await current()
while(old.status==="LOCKED"||old.status==="BETTING"&&Date.parse(old.bettingEndsAt)-Date.parse(old.serverTime)<2000){await wait(500);old=await current()}
await tool(p,{action:'clock',op:'next'})
for(let i=0;i<200;i++){let s=await current();if(s.raceId!==old.raceId&&s.status==='BETTING')return Date.now()+Date.parse(s.bettingEndsAt)-Date.parse(s.serverTime);await wait(100)}
throw Error('next timeout')}
async function run(b){
const context=()=>b.newContext({viewport:{width:1440,height:960}})
const login=await context(), home=await login.newPage()
await home.goto(base+'/racers',{waitUntil:'domcontentloaded'})
await tool(home,{action:'create',role:'user'})
if(process.argv[2]==='trade')await tool(home,{action:'points',mode:'set',amount:5000})
const cookies=await login.cookies();await login.close()
for(let i=0;i<=(process.argv[2]==='pages'?5:process.argv[2]==='arena'?3:0);i++){
const ctx=await context();await ctx.addCookies(cookies);const p=await ctx.newPage()
const rows=[],map=new Map(),marks={},origin=Date.now(),now=()=>Date.now()-origin
await p.addInitScript(()=>{let list=[];window.starts=[];window.EventSource=class extends EventSource{constructor(...a){super(...a);list.push(this);window.starts.push([Date.now(),list.filter(x=>x.readyState!==2).length])}}})
p.on('request',r=>{let u=new URL(r.url());if(!['fetch','xhr','eventsource'].includes(r.resourceType())||u.origin!==base||u.searchParams.has('_rsc'))return
let o={path:u.pathname.replace(/[a-f0-9-]{24,}/gi,'ID'),method:r.method(),t:now()};if(r.method()==='GET'&&[...map].some(([k,v])=>!v.end&&k.url()===r.url()&&k.method()==='GET'))o.overlap=true
rows.push(o);map.set(r,o)})
p.on('response',r=>{let o=map.get(r.request());if(o)o.status=r.status()})
p.on('requestfailed',r=>{let o=map.get(r);if(o)Object.assign(o,{end:now(),failed:true})})
p.on('requestfinished',async r=>{let o=map.get(r);if(o){o.end=now();o.bytes=(await r.sizes().catch(()=>({}))).responseBodySize}})
const go=path=>p.goto(base+path,{waitUntil:'domcontentloaded'})
if(process.argv[2]==='pages'){
for(let [k,path,sel] of [['me','/me','text=베팅 전적'],['shop','/shop','[aria-label="조합 미리보기"]'],['rank','/rankings','[aria-label="내 순위"] h2'],['again','/me','text=베팅 전적']]){
let t=now();await go(path);await p.locator(sel).first().waitFor();marks[k]=now()-t;await wait(2000)}
}else{
await go('/arena');await wait(4500)
if(process.argv[2]==='trade')await trade({ctx,p,go,wait,next,marks,now})
else if(i){marks.close=(await next(p))-origin;await wait(marks.close-now()+500)}
}
let starts=await p.evaluate(()=>window.starts);console.log(JSON.stringify({i,version:b.version(),origin,marks,starts,rows}));await ctx.close()
}}
chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']}).then(async b=>{try{await run(b)}finally{await b.close()}})
