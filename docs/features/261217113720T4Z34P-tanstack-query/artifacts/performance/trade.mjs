export default async({ctx,p,go,wait,next,marks,now})=>{
const press=async loc=>{await loc.first().waitFor({state:'attached',timeout:15000});await loc.first().evaluate(e=>e.click())}
await go('/shop')
await p.getByText("착용 중",{exact:true}).first().waitFor();await press(p.locator("button[aria-pressed]").filter({hasText:/[0-9]+P/}))
await press(p.locator('button:enabled').filter({hasText:/\d+P 구매/}))
let sale=p.waitForResponse(r=>r.url().endsWith('/api/collection')&&r.request().method()==='POST')
await press(p.getByText('구매 확정',{exact:true}));marks.purchase=(await sale).status()
await wait(1600);await go('/arena');await wait(3500);await next(p)
await p.route('**/api/bets/receipt',async r=>{const response=await r.fetch();await wait(2600);await r.fulfill({response}).catch(()=>{})})
await p.route('**/api/bets',async r=>{if(r.request().method()!=='POST')return r.continue()
marks.bet=(await r.fetch()).status();await r.abort('failed')})
await press(p.locator('button[aria-label*="베팅 대상 선택"]:enabled'))
await press(p.locator('[aria-label="베팅 금액"] button:enabled'))
await press(p.locator('button:enabled').filter({hasText:'베팅 확정'}))
await wait(10500);marks.confirmed=(await p.locator('body').innerText()).includes('내 베팅')
marks.off=now();await ctx.setOffline(true);await wait(1800);marks.on=now();await ctx.setOffline(false);await wait(5000)
}
