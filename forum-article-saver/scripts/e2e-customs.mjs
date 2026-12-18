// Packaged extension: inaccessible official XML, JSON fallback, local watch
// prefill, manual offline estimate and narrow-view layout with a long title.
import assert from 'node:assert/strict';
import { launchLocal,openPopup,optionsUrl,cleanup } from './harness.mjs';
const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const title='Watch fixture · '+('Very long smartphone title with additional specifications '.repeat(12));
const url='https://www.ozon.ru/product/watch-123456/';
const key='priceWatch:ozon:123456';
let direct=0,mirror=0,offline=true;
const {ctx,close}=await launchLocal({extraHosts:{
  'www.cbr.ru':({headers})=>{
    direct++;assert.equal(headers.cookie,undefined);return {status:503,body:'Unavailable'};
  },
  'www.cbr-xml-daily.ru':({url,headers})=>{
    mirror++;assert.equal(url.pathname,'/daily_json.js');assert.equal(url.search,'');assert.equal(headers.cookie,undefined);
    return offline?{status:503,body:'Unavailable'}:{status:200,contentType:'application/json',body:JSON.stringify({
      Date:date+'T00:00:00+03:00',PreviousDate:date+'T00:00:00+03:00',Timestamp:new Date().toISOString(),
      Valute:{EUR:{CharCode:'EUR',Nominal:1,Value:100,Previous:99}}
    })};
  },
  'www.ozon.ru':()=>({status:200,body:'<html><body><script type="application/ld+json">'+JSON.stringify({
    '@type':'Product',sku:'123456',name:title,url,offers:{price:30000,priceCurrency:'RUB'},
    additionalProperty:[{name:'Вес с упаковкой, г',value:'750'}]
  })+'</script><div data-widget="webIconWithText"><a href="/modal/customs-duty?product_id=123456">≈ 2200 ₽ доплата за таможенный платёж</a></div></body></html>'})
}});
try {
  const {page,pop}=await openPopup(ctx,url);
  await pop.locator('.ozon-advanced-details > summary').click();
  await pop.locator('.ozon-product-details > summary').click();
  await pop.getByRole('button',{name:'Следить за ценой'}).click();
  await pop.getByRole('button',{name:'Открыть мониторинг'}).waitFor();
  await page.close();await pop.close();
  const options=await ctx.newPage({viewport:{width:1280,height:800}});
  await options.goto(optionsUrl+'#monitor');
  const item=options.locator('.watch-item');
  assert.equal(await options.locator('#customs').evaluate(e=>e.open),false);
  assert.equal(await options.locator('#customs-rate').count(),0,'do not fetch or mount calculator until opened');
  await item.getByRole('button',{name:'Рассчитать пошлину'}).click();
  assert.equal(new URL(options.url()).hash,'#monitor');
  await item.waitFor();
  const calc=options.locator('#customs');
  await calc.waitFor();
  await calc.getByText('Курс не получен.',{exact:false}).waitFor();
  assert.equal(await options.locator('#customs-price').inputValue(),'30000');
  assert.equal(await options.locator('#customs-weight').inputValue(),'0.75');
  assert.equal(await options.locator('#customs-product').inputValue(),'ozon:123456');
  assert.equal(await options.locator('#customs-rate').inputValue(),'');
  await options.locator('#customs-rate').fill('100,00');
  if(date<'2027-01-01'){
    await calc.locator('.customs-total').filter({hasText:/2\s*189/}).waitFor();
    await calc.getByText(/32\s*189/).waitFor();
  }else await calc.getByText('Расчёт приостановлен.',{exact:false}).waitFor();
  assert.ok(direct>=1&&mirror>=1,'both sources must have been attempted');
  const snapshot=()=>options.evaluate(async key=>(await globalThis.__fasWatchState(key))[key],key);
  assert.equal((await snapshot()).points.at(-1).customs.rate,null,'manual rate must not alter history');
  const assertLayout=async width=>{
    await options.setViewportSize({width,height:800});
    const boxes=await options.evaluate(()=>{
      const bounds=id=>{const r=document.getElementById(id).getBoundingClientRect();return {left:r.left,right:r.right,width:r.width};};
      return {pageWidth:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,
        section:bounds('customs'),select:bounds('customs-product'),price:bounds('customs-price'),weight:bounds('customs-weight'),rate:bounds('customs-rate')};
    });
    assert.ok(boxes.scrollWidth<=boxes.pageWidth+1,JSON.stringify(boxes));
    for(const field of ['select','price','weight','rate']){
      const b=boxes[field];assert.ok(b.width>60&&b.left>=boxes.section.left&&b.right<=boxes.section.right+1,JSON.stringify(boxes));
    }
  };
  await assertLayout(1280);await assertLayout(390);await assertLayout(320);
  // Respect manual retry pacing; automatic failure cooldown must not prevent a
  // deliberate refresh once the brief network retry guard expires.
  await options.waitForTimeout(10100);
  offline=false;
  await calc.getByRole('button',{name:'Обновить'}).click();
  await calc.getByText(/ЦБ РФ через JSON-резерв/).waitFor({timeout:15000});
  assert.equal(await options.locator('#customs-rate').inputValue(),'100');
  const cached=await options.evaluate(async()=>(await chrome.storage.local.get('customs:cbr-rate'))['customs:cbr-rate']);
  assert.equal(cached.provider,'cbr-xml-daily');
  const before=mirror;
  await options.getByRole('link',{name:'Настройки',exact:true}).click();
  await options.getByRole('link',{name:'Мониторинг цен',exact:true}).click();
  await options.locator('#customs > summary').click();
  await options.locator('#customs').getByText(/ЦБ РФ через JSON-резерв/).waitFor();
  assert.equal(mirror,before,'same-day valid rate should be reused');
  console.log('OK: customs workspace, offline manual estimate, JSON fallback, daily cache, 320px layout and watch prefill');
}finally{await close();cleanup();}
