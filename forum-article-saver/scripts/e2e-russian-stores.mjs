// Full listing queue and product-page copy flow for the three Russian retailers; no live store requests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { launch, openPopup, cleanup, waitForValue } from './harness.mjs';

const stores=[
  {id:'ulybka',host:'www.r-ulybka.ru',listing:'/catalog/int/kosmetika/',product:'/catalog/int/goods/lip/DMD1460333/',name:'Бальзам для губ SPF 30',sku:'DMD1460333',price:160,listingHtml:`<main><div class="MuiCard-root" id="product_card_DMD1460333"><a href="/catalog/int/goods/lip/DMD1460333/"></a><img alt="Бальзам для губ SPF 30" src="/_next/image/?url=https%3A%2F%2Fcdn.example.test%2Flip.jpg&w=384&q=75"><span>160 ₽</span></div><section class="recommendations"><div class="MuiCard-root" id="product_card_SKIP"><a href="/catalog/int/goods/recommended/SKIP/"><img alt="Рекомендация"></a></div></section></main>`,detail:`<script type="application/ld+json">{"@context":"https://schema.org/","@graph":[{"@type":"Product","sku":"DMD1460333","name":"Бальзам для губ SPF 30","url":"https://www.r-ulybka.ru/catalog/int/goods/lip/DMD1460333/","description":"Увлажняющий бальзам SPF 30","brand":{"@type":"Brand","name":"Sundance"},"image":["https://cdn.example.test/lip.jpg"],"offers":{"price":160,"priceCurrency":"RUB","availability":"https://schema.org/InStock"},"aggregateRating":{"ratingValue":5,"reviewCount":3}}]}</script>`},
  {id:'perekrestok',host:'www.perekrestok.ru',listing:'/catalog/novinki',product:'/product/milk--4235685',name:'Молоко 2.5%, 900 мл',sku:'4235685',price:129.99,listingHtml:`<main><div class="product-card"><a class="product-card__link" href="/product/milk--4235685"></a><img alt="Молоко 2.5%, 900 мл" src="https://cdn.example.test/milk.jpg"><span class="product-card__price-value">129,99 ₽</span><span class="product-card__balance-badge">В наличии много</span></div><section class="ProductCardRecommendations-module__carousel"><div class="product-card"><a href="/product/skip--4230000"></a><img alt="Рекомендация"></div></section></main>`,detail:`<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","sku":4235685,"name":"Молоко 2.5%, 900 мл","url":"https://www.perekrestok.ru/product/milk--4235685","description":"Молоко пастеризованное","brand":{"name":"Маркет"},"image":"https://cdn.example.test/milk.jpg","offers":{"price":"129.99","priceCurrency":"RUB","availability":"https://schema.org/InStock"},"additionalProperty":[{"name":"Объём","value":"900 мл"}]}</script>`},
  {id:'vkusvill',host:'vkusvill.ru',listing:'/goods/sladosti-i-deserty/',product:'/goods/tort-marakuyya-18825/',name:'Торт «Маракуйя», 500 г',sku:'18825',price:640,listingHtml:`<main><div class="ProductCards__list"><div class="ProductCard js-datalayer-catalog-list-item" data-id="18825"><a class="js-datalayer-catalog-list-name" href="/goods/tort-marakuyya-18825/">Торт «Маракуйя», 500 г</a><span class="ProductCard__price">640 руб</span><img alt="Торт Маракуйя" src="https://img.vkusvill.ru/tort.webp?cache=1"></div></div></main>`,detail:`<script type="application/ld+json">{"@context":"https://schema.org/","@type":"Product","sku":18825,"name":"Торт «Маракуйя»","url":"https://vkusvill.ru/goods/tort-marakuyya-18825/","description":"Торт с фруктовым желе","brand":{"name":"ВкусВилл"},"offers":{"price":640,"priceCurrency":"RUB","availability":"https://schema.org/InStock"},"aggregateRating":{"ratingValue":4.9,"reviewCount":27851},"additionalProperty":[{"name":"Вес","value":"500 г"}]}</script>`},
];

const ctx=await launch();
try{
  for(const store of stores){
    const origin=`https://${store.host}`;
    await ctx.route(`${origin}/**`,route=>{
      const url=new URL(route.request().url());
      const body=url.pathname===store.product?`<!doctype html><html><head><title>${store.name}</title>${store.detail}</head><body><main><h1>${store.name}</h1></main></body></html>`:`<!doctype html><html><head><title>Каталог · ${store.id}</title></head><body>${store.listingHtml}</body></html>`;
      return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body});
    });
    const listingUrl=origin+store.listing,productUrl=origin+store.product;
    const {pop}=await openPopup(ctx,listingUrl);
    await pop.getByText(store.name,{exact:false}).first().waitFor();
    await pop.getByRole('button',{name:'Начать запись выдачи'}).click();
    const key=`uaeSession:${store.id}`;
    await waitForValue(pop,async key=>(await globalThis.__fasReadRecording(key))?.tasks?.length===1,key,{timeout:15000});
    await waitForValue(pop,async ({key,sku,price})=>{
      const s=(await globalThis.__fasReadRecording(key));return s?.products?.some(p=>p.sku===sku&&p.source==='product'&&p.price===price);
    },{key,sku:store.sku,price:store.price},{timeout:30000});
    const captured=await pop.evaluate(async key=>(await globalThis.__fasReadRecording(key)),key);
    assert.equal(captured.tasks.length,1,`${store.id}: recommendations must be skipped`);
    assert.equal(captured.products.length,1);
    assert.equal(captured.products[0].currency,'RUB');
    await pop.locator(`input[name="${store.id}-format"][value="json"]`).check();
    const download=pop.waitForEvent('download',{timeout:15000});download.catch(()=>{});
    await pop.getByRole('button',{name:'Стоп и скачать'}).click();
    const exported=JSON.parse(fs.readFileSync(await (await download).path(),'utf8'));
    assert.equal(exported.collection.completed,1);
    assert.equal(exported.products[0].sku,store.sku);
    const {page,productPopup}=await (async()=>{
      const page=await ctx.newPage();await page.goto(productUrl);
      const productPopup=await ctx.newPage();await productPopup.goto(`chrome-extension://${(await pop.evaluate(()=>chrome.runtime.id))}/popup.html`);
      const tabId=await productPopup.evaluate(async u=>(await chrome.tabs.query({})).filter(t=>t.url===u).sort((a,b)=>b.id-a.id)[0].id,productUrl);
      await productPopup.goto(`chrome-extension://${(await pop.evaluate(()=>chrome.runtime.id))}/popup.html?tabId=${tabId}`);
      await productPopup.waitForSelector('.popup[data-site-state]:not([data-site-state="loading"])');return {page,productPopup};
    })();
    await productPopup.locator('.market-prompt-details > summary').click();
    await productPopup.getByRole('button',{name:'Копировать промпт для ИИ',exact:true}).waitFor();
    await productPopup.getByRole('button',{name:'Копировать',exact:true}).click();
    await productPopup.getByRole('status').filter({hasText:'Скопировано'}).waitFor();
    await page.close();await productPopup.close();await pop.close();
    console.log(`✓ ${store.id}: listing capture, same-store detail enrichment, RUB data, recommendation filtering, product-page copy`);
  }
}finally{await ctx.close();cleanup();}
