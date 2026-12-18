import fs from 'node:fs'
for(const path of process.argv.slice(2)){
const records=fs.readFileSync(path,'utf8').trim().split('\n').map(line=>JSON.parse(line)).filter(r=>r.run)
if(records.length!==5)throw Error('Incomplete series')
const values=records.map(({rows,marks,documents})=>{
 const count=fn=>rows.filter(fn).length
 const ok=(step,path)=>rows.some(r=>r.step===step&&r.path===path&&r.status===200&&!r.failed)
 const missing=[]
 for(const step of ['profile','profile2','shop','shop2','week'])if(!ok(step,'/api/profile'))missing.push(step)
 for(const step of ['profile','profile2'])for(const name of ['bets','wallet'])if(!ok(step,'/api/'+name))missing.push(step+name)
 for(const step of ['shop','shop2'])if(!ok(step,'/api/collection')&&!ok(step,'/api/wallet'))missing.push(step+'balance')
 for(const step of ['week','month','week2'])if(!ok(step,'/shop/account'))missing.push(step+'account')
 if(missing.length||documents!==1)console.error({missing,documents})
 return {get:count(r=>r.method==='GET'),post:count(r=>r.method==='POST'),revisit:count(r=>r.method==='GET'&&r.step.endsWith('2')),ranking:count(r=>r.path==='/api/rankings'&&r.step==='week2'),abort:count(r=>r.failed),errors:count(r=>r.status>=400),bytes:rows.reduce((n,r)=>n+(r.bytes||0),0),missing:missing.length,week2:marks.week2,shop2:marks.shop2,profile2:marks.profile2,total:marks.profile2+marks.shop2+marks.week2}
})
console.log(path,Object.fromEntries(Object.keys(values[0]).map(k=>{const a=values.map(v=>v[k]).sort((x,y)=>x-y);return [k,[a[2],a[0],a[4]]]})))
}
