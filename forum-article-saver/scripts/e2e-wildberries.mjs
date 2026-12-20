// Packaged extension, synthetic public WB DOM based on the saved December 2026 pages.
import assert from 'node:assert/strict';
import {assertWorkspaceCollection} from './workspace-export-assert.mjs';
import { readFile } from 'node:fs/promises';
import { launchLocal,openPopup,optionsUrl,cleanup,waitForValue } from './harness.mjs';
const origin='https://www.wildberries.ru',ids=['500000101','500000102','500000103','500000104'],sellerId='236845';
const seller=origin+'/seller/'+sellerId;
const product=id=>origin+'/catalog/'+id+'/detail.aspx';
const tile=id=>'<article class="product-card" data-nm-id="'+id+'"><a data-testid="product-card-link" href="'+product(id)+'"></a><span data-testid="productName">Fixture '+id+'</span><span data-testid="productBrand">Sample</span><div data-testid="product-card-price"><ins data-testid="product-card-current-price">49 969 ₽</ins><del>85 741 ₽</del></div><span data-testid="catalogCardRating">5</span><span data-testid="catalogCardCommentCount">· 10 оценок</span><a data-testid="order-button">11 декабря</a></article>';
const grid=list=>'<div class="catalog-page__content"><div id="grid" class="product-card-list">'+list.map(tile).join('')+'</div></div>';
const info='<div class="catalog-page__seller-details"><h2>Fixture seller</h2><div class="linkRow--x"><span class="linkRating--x">4,9</span><span class="linkFeedbacks--x">826 034 оценки</span> Премиум‑продавец</div><div class="badge--x"><b class="badgeValue--x">5 893 816</b><span class="badgeName--x">товаров продано</span></div><div class="badge--x"><b class="badgeValue--x">92%</b><span class="badgeName--x">заказов выкуплено</span></div><div class="badge--x"><b class="badgeValue--x">5 лет 6 мес</b><span class="badgeName--x">на Wildberries</span></div></div>';
let price=49969,status=200;
const requests=[];
function details(id){
  const money=n=>String(n)+' ₽';
  const base='<div class="product-page" data-testid="'+id+'"><a data-testid="product-line-name" href="'+product(id)+'">Sample</a><h2 class="productTitle--x">Fixture '+id+'</h2><a data-testid="product-brand-link" href="/brands/sample">Sample</a><span data-testid="product-price-final">'+money(price)+'</span><button data-testid="product-price-wallet">'+money(price-1000)+'</button><span class="priceBlockOldPrice--x">85 741 ₽</span><button class="priceBlockCustomCharges--x">Пошлина + 5 486 ₽</button><a data-testid="product-header-reviews" href="/catalog/'+id+'/feedbacks?size=12345678">5 · 10 оценок</a><div data-testid="product-characteristics-short"><table><tr data-characteristic="Вес с упаковкой, г"><th>Вес с упаковкой, г</th><td>750</td></tr></table></div><button id="expand" data-testid="product-characteristics-button">Характеристики и описание</button><div class="deliveryInfoWrap--x"><span class="deliveryTitleWrapper--x">17–21 декабря ,</span> склад продавца</div><a data-testid="product-seller-link" href="'+seller+'"><span class="sellerInfoNameDefaultText--x">Fixture seller</span><span class="sellerInfoRatingText--x">4,9</span></a><span data-testid="cardId">'+id+'</span></div>';
  const modal='<div role="dialog"><h2>Характеристики и описание</h2><table><tr><th>Модель</th><td>Fixture</td></tr><tr><th>Вес с упаковкой, г</th><td>750</td></tr></table></div>';
  const description='<h3>Описание</h3><p>Expanded fixture description for '+id+'</p>';
  // Specifications and description hydrate separately, as on a real SPA.
  return '<div id="shell">Loading</div><script>setTimeout(()=>{document.getElementById("shell").outerHTML='+JSON.stringify(base)+';document.getElementById("expand").onclick=()=>{document.body.insertAdjacentHTML("beforeend",'+JSON.stringify(modal)+');setTimeout(()=>document.querySelector("[role=dialog]").insertAdjacentHTML("beforeend",'+JSON.stringify(description)+'),850);};},300)</script>';
}
const response=(body,title='Fixture',code=200)=>({status:code,body:'<html><head><title>'+title+'</title></head><body><header>PRIVATE_GEO_NOT_FOR_EXPORT</header>'+body+'</body></html>'});
const {ctx,close}=await launchLocal({extraHosts:{
  'www.wildberries.ru':({url:u})=>{
    const id=u.pathname.match(/^\/catalog\/(\d+)\/detail\.aspx$/)?.[1];
    if(id){
      requests.push(id);
      // The first navigation of one synthetic product returns an empty shell.
      // The same queued item may be retried once, without bypassing restrictions.
      if(id===ids[2]&&requests.filter(x=>x===id).length===1)return response('<div>Loading fixture</div>');
      return status===429?response('Too many requests','Too many requests',429):response(details(id));
    }
    if(u.pathname.startsWith('/seller/'))return response('<div class="catalog-page--seller">'+info+grid([ids[0]])+'<aside>'+tile('999999999')+'</aside></div>');
    if(u.pathname.startsWith('/brands/'))return response(grid([ids[0],ids[2]]));
    if(u.pathname.includes('search.aspx'))return response(grid([ids[1],ids[3]]));
    return response(grid([ids[0]])+'<aside>'+tile('999999999')+'</aside>');
  },
  'www.cbr.ru':()=>({status:503,body:'Unavailable'}),
  'www.cbr-xml-daily.ru':()=>({status:503,body:'Unavailable'})
}});
try{
  const {page,pop}=await openPopup(ctx,origin+'/catalog/elektronika/smartfony');
  const panel=pop.locator('section[aria-label="Wildberries"]');
  await panel.getByText('Категория · товаров: 1',{exact:true}).waitFor();
  await panel.getByRole('combobox',{name:'Формат'}).selectOption('json');
  await panel.getByRole('button',{name:'Начать запись'}).click();
  const ready=async(p,n)=>{try{await waitForValue(p,async n=>{
    const s=(await globalThis.__fasReadRecording('wbSession'));
    return s?.active&&s.products.length===n&&s.products.every(p=>p.source==='product'&&p.detailsLevel==='expanded'&&p.description)&&s.sellers.some(s=>s.source==='store')&&s.tasks.every(t=>t.state==='done');
  },n,{timeout:70000});}catch(error){
    const snapshot=await p.evaluate(async()=>{
      const s=(await globalThis.__fasReadRecording('wbSession'));
      const log=await chrome.runtime.sendMessage({type:'fas/debug-read'});
      const work=await chrome.runtime.sendMessage({type:'fas/work'});
      return {session:s&&{active:s.active,paused:s.paused,lastError:s.lastError,failures:s.failures,
        products:s.products.map(p=>({id:p.id,source:p.source,details:p.detailsLevel,price:p.price!=null,description:!!p.description,characteristics:p.characteristics.length})),
        sellers:s.sellers.map(p=>({id:p.id,source:p.source})),tasks:s.tasks.map(t=>({kind:t.kind,state:t.state,error:t.error,tabId:t.tabId}))},
        events:log?.events.filter(e=>e.site==='Wildberries').slice(-60),
        active:work?.marketplace.filter(w=>w.site==='Wildberries').map(w=>({kind:w.kind,tabId:w.tabId,item:w.item}))};
    }).catch(()=>null);
    console.error('WB readiness failed',JSON.stringify({expected:n,requests,snapshot}));throw error;
  }};
  await ready(pop,1);
  // SPA pagination and lazy-loaded card: exactly one extra article.
  await page.evaluate(html=>{history.pushState({},'','?page=2');document.querySelector('#grid').insertAdjacentHTML('beforeend',html);},tile(ids[1]));
  await ready(pop,2);
  const brand=await openPopup(ctx,origin+'/brands/sample');
  await brand.pop.getByText('Бренд · товаров: 2',{exact:true}).waitFor();
  await ready(brand.pop,3);
  const search=await openPopup(ctx,origin+'/catalog/0/search.aspx?search=fixture');
  await search.pop.getByText('Поиск · товаров: 2',{exact:true}).waitFor();
  await ready(search.pop,4);
  const shop=await openPopup(ctx,seller);
  await shop.pop.getByText('Каталог продавца · товаров: 1',{exact:true}).waitFor();
  await ready(shop.pop,4);
  const s=await shop.pop.evaluate(async()=>(await globalThis.__fasReadRecording('wbSession')));
  assert.deepEqual(new Set(s.products.map(p=>p.id)),new Set(ids));
  assert.equal(s.sellers.length,1);
  assert.equal(s.sellers[0].soldCount,5893816);
  assert.equal(s.sellers[0].buyoutPercent,92);
  assert.equal(s.sellers[0].ratingsCount,826034);
  assert.equal(s.tasks.filter(t=>t.kind==='store').length,1);
  assert.deepEqual(new Set(requests),new Set(ids));
  for(const id of ids){const attempts=requests.filter(x=>x===id).length;assert.ok(attempts>=1&&attempts<=2,'bounded retry for '+id);}
  assert.equal(requests.filter(x=>x===ids[2]).length,2,'empty document was retried exactly once');
  assert.ok(s.products.every(p=>p.price===49969&&p.walletPrice===48969&&p.customsPayment===5486&&p.delivery==='17–21 декабря'));
  assert.doesNotMatch(JSON.stringify(s),/PRIVATE_GEO_NOT_FOR_EXPORT|999999999|search=fixture/);
  // Stale popup stop commands must not affect the current recording.
  await shop.pop.evaluate(async()=>{
    const before=await globalThis.__fasReadRecording('wbSession');
    if(!before?.active)throw Error('Expected active fixture');
    const reply=await chrome.runtime.sendMessage({type:'fas/wb-stop',sessionId:'obsolete-fixture'});
    if(reply?.error!=='RECORDING_CHANGED')throw Error('Stale stop was not rejected');
    const after=await globalThis.__fasReadRecording('wbSession');
    if(!after?.active||after.id!==before.id)throw Error('Stale stop altered recording');
  });
  const dl=shop.pop.waitForEvent('download');
  await shop.pop.getByRole('button',{name:'Стоп и скачать'}).click();
  const d=await dl;
  assert.match(d.suggestedFilename(),/^Wildberries - .+ - .+\.json$/);
  const json=JSON.parse(await readFile(await d.path(),'utf8'));
  assert.equal(json.products.length,4);assert.equal(json.sellers.length,1);
  assert.equal(json.collection.productsRead,4);
  await assertWorkspaceCollection(ctx,'wb',json);
  const one=await openPopup(ctx,product(ids[0]));
  const p=one.pop.locator('section[aria-label="Wildberries"]');
  await p.getByRole('button',{name:'Следить за ценой'}).click();
  await p.getByRole('button',{name:'Открыть мониторинг'}).waitFor();
  await one.page.close();await one.pop.close();
  const opt=await ctx.newPage();await opt.goto(optionsUrl+'#monitor');
  const item=opt.locator('.watch-item');await item.getByText('Fixture '+ids[0],{exact:true}).waitFor();
  const key='priceWatch:wb:'+ids[0];
  const check=()=>opt.evaluate(async key=>{await globalThis.__fasPatchWatch(key,{next:0});await chrome.alarms.create('price-watch',{when:Date.now()+100});},key);
  price=47000;await check();
  await waitForValue(opt,async key=>{
    const w=(await globalThis.__fasWatchState(key))[key];return w?.points.some(p=>p.source==='browser'&&p.price===47000&&p.wallet===46000&&p.dutyRub===5486);
  },key,{timeout:70000});
  status=429;await check();
  await waitForValue(opt,async key=>{
    const d=await globalThis.__fasWatchState([key,'priceBlock:Wildberries']);
    return d['priceBlock:Wildberries']>Date.now()&&!!d[key].error;
  },key,{timeout:70000});
  const w=await opt.evaluate(async k=>(await globalThis.__fasWatchState(k))[k],key);
  assert.equal(w.points.at(-1).price,47000);
  const before=requests.length;await check();await opt.waitForTimeout(3000);assert.equal(requests.length,before);
  console.log('OK: WB categories, SPA/lazy capture, seller/brand/search, expanded products, export, browser price history, restriction cooldown');
}finally{await close();cleanup();}

