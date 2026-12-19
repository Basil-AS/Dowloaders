// Installed Chromium extension, entirely synthetic fixtures; no real user HTML or live requests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {launch,openPopup,cleanup,waitForValue} from './harness.mjs';
const origin='https://lavka.yandex.ru',listing=origin+'/search?text=example',key='uaeSession:lavka';
const products=[{id:'example-1',slug:'example-milk',name:'Example Milk',price:105},{id:'example-2',slug:'example-meal',name:'Example Meal',price:209}];
const url=p=>origin+'/good/'+p.slug;
const state=p=>({type:'good',id:p.id,deepLink:p.slug,longTitle:p.name,amount:'100 г',currentPrice:p.price,currentPriceSigned:p.price+' ₽',available:true,descriptionBlocks:[{title:'Полный состав',value:'Example ingredients',type:'text'}]});
const script=rows=>'<script id="storedehydratedstate-data" type="mime/invalid">'+JSON.stringify({products:{regular:rows.map(state)},authContext:{token:'fixture-secret'},currentAddress:{value:'fixture-private-address'}})+'</script>';
const card=p=>'<div data-testid="product-id-'+p.id+'"><div data-testid="product-card"><a href="/good/'+p.slug+'"></a><h3>'+p.name+'</h3><span data-testid="price-text">'+p.price+' ₽</span></div></div>';
const detail=p=>'<html><head><title>'+p.name+'</title><link rel="canonical" href="'+origin+'/">'+script([p])+'</head><body><main data-testid="good-page-desktop"><div data-testid="product-card-header"><h1 data-testid="product-title">'+p.name+'</h1><span data-testid="product-amount">100 г</span></div><div data-testid="product-info"><section data-testid="add-to-cart-bar"><span data-testid="price-text">'+p.price+' ₽</span></section><div data-testid="description-item-ingredientsLoc"><div><h3>Полный состав</h3><span>Example ingredients</span></div></div></div></main></body></html>';
const ctx=await launch();
let blocked=true,requests=[];
try{
  await ctx.route(origin+'/**',route=>{
    const u=new URL(route.request().url()),p=products.find(p=>u.pathname==='/good/'+p.slug);
    if(p){
      if(route.request().resourceType()==='fetch'){requests.push(p.id);if(p.id==='example-2'&&blocked)return route.fulfill({status:429,contentType:'text/html',body:'Rate limited'});}
      return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:detail(p)});
    }
    return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:'<html><head><title>Example catalog</title>'+script(products)+'</head><body><main data-testid="category-page-desktop">'+products.map(card).join('')+'<div data-testid="product-upsale">'+card({id:'ignored',slug:'ignored',name:'Ignore',price:1})+'</div></main></body></html>'});
  });
  const {page,pop}=await openPopup(ctx,url(products[0]));
  const saved=()=>pop.evaluate(key=>globalThis.__fasReadRecording(key),key);
  const completed=n=>waitForValue(pop,async ({key,n})=>{
    const s=await globalThis.__fasReadRecording(key);return s?.products?.filter(x=>x.source==='product').length===n&&s.tasks?.filter(x=>x.state==='done').length===n;
  },{key,n},{timeout:20000});
  const productPrice=pop.locator('.product-price');await productPrice.waitFor();
  assert.equal(await productPrice.getAttribute('aria-label'),'Example Milk');
  await pop.getByRole('button',{name:'Запись по карточкам'}).click();
  await completed(1);
  await page.goto(url(products[1]));await completed(2);
  assert.equal((await saved()).mode,'manual');
  assert.deepEqual(requests,[],'manual recording must not fetch details automatically');
  await page.goto(url(products[0]));await completed(2);
  await pop.reload();await pop.locator('input[name="lavka-format"][value="json"]').check();
  const manualDownload=pop.waitForEvent('download',{timeout:15000});manualDownload.catch(()=>{});
  await pop.getByRole('button',{name:'Стоп и скачать'}).click();
  const manual=JSON.parse(fs.readFileSync(await (await manualDownload).path(),'utf8'));
  assert.equal(manual.collection.mode,'manual');assert.equal(manual.collection.completed,2);
  assert.equal(manual.products.length,2);
  assert.ok(manual.products.every(p=>p.composition==='Example ingredients'&&p.currency==='RUB'));
  assert.ok(!JSON.stringify(manual).includes('fixture-secret')&&!JSON.stringify(manual).includes('fixture-private-address'));
  await page.goto(listing);await pop.reload();
  await pop.getByRole('button',{name:'Начать запись выдачи'}).click();
  const replace=pop.getByRole('button',{name:'Заменить',exact:true});await replace.waitFor();await replace.click();
  await waitForValue(pop,async key=>{const s=await globalThis.__fasReadRecording(key);return s?.paused&&s.lastError==='SITE_BLOCKED'&&s.tasks?.filter(t=>t.state==='done').length===1;},key,{timeout:30000});
  assert.deepEqual(requests,['example-1','example-2']);
  blocked=false;
  await pop.getByRole('button',{name:'Продолжить / повторить'}).click();
  await completed(2);
  assert.equal((await saved()).mode,'auto');assert.equal((await saved()).tasks.length,2);
  await pop.locator('input[name="lavka-format"][value="json"]').check();
  const autoDownload=pop.waitForEvent('download',{timeout:15000});autoDownload.catch(()=>{});
  await pop.getByRole('button',{name:'Стоп и скачать'}).click();
  const automatic=JSON.parse(fs.readFileSync(await (await autoDownload).path(),'utf8'));
  assert.equal(automatic.collection.mode,'auto');assert.equal(automatic.collection.completed,2);assert.equal(automatic.collection.pending,0);
  assert.deepEqual(automatic.products.map(p=>p.sku),products.map(p=>p.id));
  console.log('PASS Lavka manual card navigation, no manual fetches, automatic queue, 429 pause/retry, deduplication and JSON exports');
}finally{await ctx.close();cleanup();}
