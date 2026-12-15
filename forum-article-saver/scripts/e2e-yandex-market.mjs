// Synthetic end-to-end fixture. No live marketplace requests or personal data.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {launch,openPopup,cleanup,waitForValue} from './harness.mjs';
import {assertPopupSurface} from './popup-layout-assert.mjs';

const origin='https://market.yandex.ru',listing=origin+'/search?text=sample';
const first='900719925474099321',second='900719925474099322',voucher='900719925474099324',recommendation='900719925474099323';
const path=id=>'/card/example/'+id;
const state=(id,seller='30001')=>({oskuId:id,marketSku:'20001',businessId:seller,price:6000,additionalPrices:[{priceType:'yaBank',priceValue:3000},{priceType:'withDiscount',priceValue:3100}],isAvailable:true,rating:{rating:4.4,gradesCount:1273,numReviews:328,purchaseCount:4567},availableDelivery:[{type:'COURIER',dateFrom:'2025-01-03',dateTo:'2025-01-04'}],privateAccount:'DO_NOT_EXPORT'});
const snippet=(id,seller)=>'<div data-zone-name="productSnippet" data-zone-data=\''+JSON.stringify(state(id,seller))+'\'><a data-auto="snippet-link" href="'+path(id)+'?cpc=DO_NOT_EXPORT"><span data-auto="snippet-title">Example iron '+id.slice(-1)+'</span></a><div data-zone-name="price"><span>Цена с картой Яндекс Пэй</span><span data-auto="snippet-price-current">3 000 ₽</span></div></div>';
const organic=html=>'<div data-auto="searchOrganic">'+html+'</div>';
const body=html=>'<html><head><title>Example</title></head><body>'+html+'</body></html>';
const ctx=await launch();
try{
  await ctx.route(origin+'/**',route=>{
    const url=new URL(route.request().url()),id=url.pathname.split('/').at(-1);
    if(url.pathname.startsWith('/card/')){
      if(id===voucher){
        const ld={'@type':'Product',url:origin+path(id),sku:'20001',name:'Example digital voucher',
          offers:{'@type':'Offer',price:850,priceCurrency:'RUB',seller:{url:origin+'/business--example/30001?trace=DO_NOT_EXPORT'}}};
        return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:body('<script type="application/ld+json">'+JSON.stringify(ld)+'</script>')});
      }
      // Same card/SKU but different seller must fail enrichment, not overwrite the listing.
      const seller=id===second?'30002':'30001';
      return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:body('<h1 data-auto="productCardTitle">Example detail</h1><div data-apiary-widget-name="@card/DefaultOfferUnified">'+snippet(id,seller)+'</div><div data-apiary-widget-name="@card/AboutDescriptionV2"><div data-zone-name="description">Public product description</div></div>')});
    }
    return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:body(organic(snippet(first))+organic(snippet(second))+organic(snippet(voucher))+'<div data-auto="searchIncut">'+organic(snippet(recommendation))+'</div>')});
  });
  const {pop}=await openPopup(ctx,listing);
  await pop.getByText('Example iron 1',{exact:false}).first().waitFor();
  await pop.evaluate(async()=>chrome.storage.sync.set({settings:{format:'json',lang:'ru'}}));
  await pop.reload();
  await pop.getByRole('button',{name:'Скачать страницу'}).waitFor();
  await assertPopupSurface(pop,'.market-panel');
  const snapshot=pop.waitForEvent('download',{timeout:15000});snapshot.catch(()=>{});
  await pop.getByRole('button',{name:'Скачать страницу'}).click();
  const file=await snapshot, data=JSON.parse(fs.readFileSync(await file.path(),'utf8'));
  assert.equal(data.market,'yandexmarket');
  assert.deepEqual(data.products.map(p=>p.sku),[first,second,voucher]);
  assert.equal(data.products[0].price,null);
  assert.equal(data.products[0].payPrice,3000);
  assert.equal(data.products[0].dataQuality.fieldStates.price,'unknown');
  assert.ok(!JSON.stringify(data).includes('DO_NOT_EXPORT'));
  await pop.getByRole('button',{name:'Начать запись выдачи'}).click();
  const key='uaeSession:yandexmarket';
  await waitForValue(pop,async key=>{
    const s=(await chrome.storage.local.get(key))[key];return s?.tasks?.length===3&&s.tasks.every(t=>t.state!=='pending');
  },key,{timeout:35000});
  const saved=await pop.evaluate(async key=>(await chrome.storage.local.get(key))[key],key);
  assert.equal(saved.tasks.filter(t=>t.state==='done').length,2);
  assert.equal(saved.products.find(p=>p.sku===voucher).structuredOfferPrice,850);
  assert.equal(saved.tasks.find(t=>t.url.endsWith(second)).error,'IDENTITY_MISMATCH');
  assert.equal(saved.products.find(p=>p.sku===second).source,'listing');
  assert.equal(saved.products.find(p=>p.sku===first).source,'product');
  assert.ok(saved.products.find(p=>p.sku===first).listingPriceObservations.length);
  const download=pop.waitForEvent('download',{timeout:15000});download.catch(()=>{});
  await pop.getByRole('button',{name:'Стоп и скачать'}).click();
  const exported=JSON.parse(fs.readFileSync(await (await download).path(),'utf8'));
  assert.equal(exported.collection.completed,2);
  assert.equal(exported.collection.failed,1);
  assert.equal(exported.products.length,3);
  assert.ok(!JSON.stringify(exported).includes('DO_NOT_EXPORT'));
  console.log('Yandex Market: primary listing, exact long IDs, price semantics, guarded detail queue and partial JSON export');
}finally{await ctx.close();cleanup();}
