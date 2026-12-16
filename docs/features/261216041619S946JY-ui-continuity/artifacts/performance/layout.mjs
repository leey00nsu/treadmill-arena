import {createRequire} from 'node:module'
const load = createRequire(import.meta.url)
const {chromium} = load('playwright')
const base = process.env.UI_BASE || 'http://127.0.0.1:3491'
const fixture = load('./fixture.json')
if(process.env.DRAIN) fixture.runtime={phase:'DRAINING',version:'local-test'}
const delay = t => new Promise(r=>setTimeout(r,t))
;(async()=>{
 const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']})
 try {
 for (const width of [1440,390]) for (const entry of ['direct','reload','home']) for(let i=1;i<=Number(process.env.REPS||3);i++){
  const p=await b.newPage({viewport:{width,height:width===390?844:900},hasTouch:width===390})
  await p.addInitScript(f=>{
   const native=window.EventSource
   window.EventSource=class extends EventTarget {
    constructor(url){super();if(!url.includes('/api/races/events'))return new native(url)
     this.readyState=0
     this.id=setTimeout(()=>{this.readyState=1;this.dispatchEvent(new Event('open'));this.dispatchEvent(new MessageEvent('race',{data:JSON.stringify(f),lastEventId:'1.1'}))},2000)}
    close(){clearTimeout(this.id);this.readyState=2}
   }
   window.framesUI=[]
   window.gridGaps=0
   window.visibleScene=()=>{
     const canvas=document.querySelector('[data-race-motion][data-visible="true"] canvas')
     return !!canvas && canvas.width>0 && canvas.height>0 && canvas.checkVisibility({opacityProperty:true,visibilityProperty:true})
   }
   function frame(){
    const grid=location.pathname==='/arena'&&document.querySelector('[class*="_grid"]')
    if(window.framesUI.length&&!grid) window.gridGaps++
    if(grid||window.framesUI.length){
      const boxes=['[role=banner]','[class*="_match"]','[class*="_roster"]',innerWidth<700?'[role="tablist"][aria-label="경기 정보"]':'[class*="_bottomTabs"]'].map(q=>{
       const el=document.querySelector(q), r=el?.getBoundingClientRect()
       return r?.height?[r.x,r.y,r.right,r.bottom]:null})
      const key=JSON.stringify(boxes)
      if(key!==window.prev){window.prev=key;window.framesUI.push([Math.round(performance.now()),boxes])}
    }
    requestAnimationFrame(frame)
   }
   requestAnimationFrame(frame)
  },fixture)
  let first=true
  await p.route('**/api/races/current',async route=>{
   if(first){first=false;await delay(2000)}
   await route.fulfill({json:fixture}).catch(()=>{})
  })
  await p.goto(base+(entry==='home'?'/':'/arena'),{waitUntil:'domcontentloaded'})
  if(entry==='reload'){first=true;await p.reload({waitUntil:'domcontentloaded'})}
  if(entry==='home'){await p.waitForTimeout(350);first=true;await p.locator('nav a[href="/arena"]').first().click()}
  await p.waitForFunction(()=>location.pathname==='/arena'&&window.visibleScene(),null,{timeout:12000})
  await delay(1050)
  const sample=await p.evaluate(()=>({canvas:window.visibleScene(),frames:window.framesUI,gridGaps:window.gridGaps,draining:document.body.innerText.includes("이번 경기 후 업데이트합니다.")}))
  console.log(JSON.stringify({width,entry,i,chrome:b.version(),...sample}))
  if(!sample.canvas || sample.gridGaps || !sample.frames.length || sample.draining!==!!process.env.DRAIN ||
    sample.frames.some(([,boxes])=>boxes.some(box=>!box)||JSON.stringify(boxes)!==JSON.stringify(sample.frames[0][1])))process.exitCode=1
  await p.context().close()
 }
 } finally {await b.close()}
})()
