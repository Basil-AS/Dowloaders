import {it,expect} from 'vitest';
import { DOMParser } from 'linkedom/worker';
import { readWatchDocument,watchRouteMatches,watchPriceFingerprint } from './price-watch-reader';
import { pricePoint,watchOrigins } from './price-watch';
const doc=(body:string,title='Fixture')=>new DOMParser().parseFromString('<html><head><title>'+title+'</title></head><body>'+body+'</body></html>','text/html') as unknown as Document;
const ozon='https://www.ozon.ru/product/watch-123456/';
const ali='https://aliexpress.ru/item/5550000000001.html?sku_id=5550000000002';
const aliPage=(sku='5550000000002')=>doc('<script id="__AER_DATA__" type="application/json">'+JSON.stringify({widgets:[{widgetId:'bx/GlowAsyncProductContextWidget/1',props:{id:'5550000000001',activeSkuId:sku,name:'Phone'}}]})+'</script><div class="HazeProductPrice_SnowPrice__container__x"><span class="HazeProductPrice_SnowPrice__mainM__x">1200 ₽</span><span class="HazeProductPrice_SnowPrice__priceWithCoupon__x">1100 ₽</span></div>');
it('accepts a browser-rendered Ozon card with verified article and separate payment conditions',()=>{
 const d=doc('<script type="application/ld+json">'+JSON.stringify({'@type':'Product',sku:'123456',name:'Phone',offers:{price:1200,priceCurrency:'RUB'}})+'</script><div data-widget="webPrice">1100 ₽ С Ozon Картой</div>');
 const r=readWatchDocument(d,ozon,ozon);
 expect(r.product).toMatchObject({sku:'123456',price:1200,cardPrice:1100});
 expect(watchPriceFingerprint(r.product!)).not.toBe(watchPriceFingerprint({...r.product!,price:1300}));
 expect(readWatchDocument(d,ozon,ozon.replace('123456','123457'))).toMatchObject({error:'IDENTITY_MISMATCH'});
 expect(readWatchDocument(doc('loading'),ozon,ozon)).toEqual({error:'NO_PRICE'});
});
it('accepts only the same Ali variant, including verified alias redirect without SKU in URL',()=>{
 const alias=ali.replace('://','://www.').split('?')[0]!;
 const r=readWatchDocument(aliPage(),ali,alias);
 expect(r.product).toMatchObject({skuId:'5550000000002',price:1200,couponPrice:1100});
 expect(pricePoint(r.product!,1,'browser').variantId).toBe('5550000000002');
 expect(readWatchDocument(aliPage('5550000000003'),ali,alias)).toMatchObject({error:'SKU_MISMATCH'});
 expect(watchRouteMatches(ali,'https://evil.test/item/5550000000001.html')).toBe(false);
 expect(watchOrigins(ali)).toEqual(['https://aliexpress.ru/*','https://www.aliexpress.ru/*']);
});
it('distinguishes actual browser restrictions and missing data; never records an error page as a price',()=>{
 expect(readWatchDocument(doc('Too many requests','429 Too many requests'),ozon,ozon)).toEqual({error:'HTTP 429',blocked:true});
 expect(readWatchDocument(aliPage(),ali,ali,403)).toEqual({error:'HTTP 403',blocked:true});
 expect(readWatchDocument(doc('Please retry','Access denied'),ali,ali)).toEqual({error:'VERIFICATION',blocked:true});
 expect(readWatchDocument(doc('loading'),ali,ali)).toEqual({error:'NO_PRICE'});
});

it('recognizes a verified widget-only Ozon card with a visible ruble price and unrelated structured recommendations',()=>{
 const d=doc('<div id="state-webProductMainWidget-1" data-state=\'{"sku":"123456"}\'></div><div data-widget="webProductHeading"><h1>Phone</h1></div><div data-widget="webPrice"><span class="tsHeadline500Medium">1 200 ₽</span></div><script type="application/ld+json">{"@type":"Product","sku":"999999","name":"Other"}</script>');
 expect(readWatchDocument(d,ozon,ozon).product).toMatchObject({sku:'123456',price:1200,currency:'RUB'});
});
