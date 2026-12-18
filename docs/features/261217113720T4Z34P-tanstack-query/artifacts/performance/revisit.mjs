import {createRequire} from "node:module";const {chromium}=createRequire(import.meta.url)(process.env.PW||"playwright")
const base='http://127.0.0.1:3502', wait=ms=>new Promise(r=>setTimeout(r,ms))
const tool=(p,c)=>p.evaluate(async c=>{const s=await fetch('/dev/tools').then(r=>r.json());if(!c)return s
if(c.action==='clock')Object.assign(c,{version:s.clock.version,raceId:s.raceId})
if(c.action==='points')c.scope=s.editor.scope
const r=await fetch('/dev/tools',{method:'POST',headers:{'content-type':'application/json','X-Arena-CSRF':s.csrf},body:JSON.stringify({...c,requestId:crypto.randomUUID()})})
if(!r.ok)throw Error(r.status+':'+(await r.json()).error)},c)
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']})
try {
 const login=await browser.newPage()
 await login.goto(base+'/racers',{waitUntil:'domcontentloaded'})
 await tool(login,{action:'create',role:'user'})
 const cookies=await login.context().cookies()
 await login.close()
 for(let run=0;run<6;run++){
  const ctx=await browser.newContext({viewport:{width:1440,height:960}})
  await ctx.addCookies(cookies)
  const p=await ctx.newPage()
  const origin=Date.now(), now=()=>Date.now()-origin
  let step='profile',documents=0
  const rows=[],marks={},requests=new Map()
  p.on('request',r=>{
   if(r.isNavigationRequest()&&r.frame()===p.mainFrame())documents++
   const u=new URL(r.url())
   if(!/^\/(api\/|shop\/account)/.test(u.pathname)||u.origin!==base||u.searchParams.has('_rsc'))return
   const o={step,path:u.pathname,method:r.method(),t:now()}
   if(o.path==='/api/rankings')o.period=u.searchParams.get('period')
   rows.push(o);requests.set(r,o)
  })
  p.on('response',r=>{const o=requests.get(r.request());if(o)o.status=r.status()})
  p.on('requestfailed',r=>{const o=requests.get(r);if(o)Object.assign(o,{failed:true,end:now()})})
  p.on('requestfinished',async r=>{const o=requests.get(r);if(o){o.end=now();o.bytes=(await r.sizes().catch(()=>({}))).responseBodySize}})
  const press=async selector=>{const e=p.locator(selector).first();await e.waitFor({state:'attached',timeout:9000});await e.evaluate(el=>el.click())}
  const nav=path=>press('nav[aria-label="주 메뉴"] a[href="/'+path+'"]')
  const profile='text=베팅 전적',shop='aside[aria-label="조합 미리보기"] strong:text-is("착용 중")',rank='[aria-label="내 순위"][data-status]:not([data-status="guest"]):not([data-status="error"])'
  async function sample(name,action,selector){
   step=name;const t=now();await action()
   await p.locator(selector).first().waitFor({timeout:12000})
   marks[name]=now()-t;await wait(1100)
  }
  const tab=async name=>{const button=p.locator('[aria-label="기간"] button').filter({hasText:name});await button.evaluate(el=>el.click());await p.locator('[aria-label="기간"] button[aria-pressed="true"]').filter({hasText:name}).waitFor()}
  try {
   await sample('profile',()=>p.goto(base+'/me',{waitUntil:'domcontentloaded'}),profile)
   await sample('shop',()=>nav('shop'),shop)
   await sample('week',()=>nav('rankings'),rank)
   await sample('month',()=>tab('이번 달'),rank)
   await sample('week2',()=>tab('이번 주'),rank)
   await sample('shop2',()=>nav('shop'),shop)
   await sample('profile2',async()=>{await press('[aria-label="계정 메뉴"]');await press('a[href="/me"]')},profile)
   if(documents!==1)throw Error('document changed')
  }finally{
   console.log(JSON.stringify({run,origin,browser:browser.version(),documents,marks,rows}))
   await ctx.close()
  }
 }
}finally{await browser.close()}
