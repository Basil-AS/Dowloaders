import { describe,it,expect } from 'vitest';
import { DOMParser as WorkerParser } from 'linkedom/worker';
import { parseOzonProduct } from './ozon';
import { parseAliProduct } from './aliexpress';
import type { WbProduct } from './wildberries';
import { watchTarget,pricePoint,fell,defaultWatchMinutes,watchMinutes,nextWatchCheck,isWatchMinutes,recoverWatchSchedule,type Watch } from './price-watch';

const ozon = 'https://www.ozon.ru/product/phone-123456/';
const ali = 'https://aliexpress.ru/item/123456.html?sku_id=22';
const doc = (body:string)=>new WorkerParser().parseFromString('<html><head></head><body>'+body+'</body></html>','text/html') as unknown as Document;
describe('price monitoring',()=>{
  it('deduplicates slugs and tracking, separates Ali variants and rejects non-product origins',()=>{
    expect(watchTarget(ozon+'?ad=1')?.id).toBe(watchTarget(ozon.replace('phone-',''))?.id);
    expect(watchTarget(ali+'&utm=123')?.url).toBe(ali);
    expect(watchTarget(ali)?.id).not.toBe(watchTarget(ali.replace('22','23'))?.id);
    for(const url of ['https://ozon.ru.evil.test/product/123/','https://foo@ozon.ru/product/123','https://ozon.ru/search/','https://aliexpress.ru/store/123456']) expect(watchTarget(url)).toBeNull();
  });
  it('reads the regular price, bank offer and coupon separately in the worker DOM',()=>{
    const schema = {'@type':'Product',sku:'123456',name:'Phone',description:'<p>Text</p>',offers:{price:1000,priceCurrency:'RUB'}};
    const p=parseOzonProduct(doc('<script type="application/ld+json">'+JSON.stringify(schema)+'</script><div data-widget="webPrice">900 ₽ С Ozon Картой</div><div data-widget="webCoupon">Купон 50 ₽</div>'),new URL(ozon))!;
    expect(pricePoint({...p,customsPayment:{amountRub:3100,approximate:true,displayedText:'≈ 3100 ₽',detailsUrl:null,source:'ozon-product-page'}})).toMatchObject({dutyRub:3100,dutyApproximate:true});
    const point=pricePoint(p,10,'public');
    expect(point).toMatchObject({price:1000,card:900,terms:['Купон 50 ₽']});
    expect(fell(point,{...point,card:800})).toBe(true);
    expect(fell(point,{...point,price:999})).toBe(false);
    expect(fell(point,{...point,price:999,currency:'USD'})).toBe(false);
    expect(fell(point,{...point,price:999,source:'page'})).toBe(false);
  });
  it('retains dated Ali announcements without turning them into a current drop',()=>{
    const widget = {widgets:[{widgetId:'bx/GlowAsyncProductContextWidget/1',props:{id:'123456',activeSkuId:'22',name:'Phone'}}]};
    const d=doc('<script id="__AER_DATA__" type="application/json">'+JSON.stringify(widget)+'</script>'+
      '<div class="HazeProductPrice_SnowPrice__container__x"><span class="HazeProductPrice_SnowPrice__mainM__x">1 200 ₽</span><span>С 15 декабря будет стоить 990 ₽</span></div>');
    expect(pricePoint(parseAliProduct(d,new URL(ali))!)).toMatchObject({price:1200,coupon:null,offer:'С 15 декабря будет стоить 990 ₽'});
    expect(pricePoint({...parseAliProduct(d,new URL(ali))!,customsPayment:0,customsApproximate:false})).toMatchObject({dutyRub:0,dutyApproximate:false});
    expect(parseAliProduct(d,new URL(ali.replace('22','23')))).toBeNull();
  });
});

it('preserves the legacy 11-hour default, validates presets and supports inherited/paused intervals',()=>{
  expect(defaultWatchMinutes(undefined)).toBe(660);
  expect(defaultWatchMinutes('30')).toBe(660);
  expect(isWatchMinutes(1)).toBe(false);
  expect(watchMinutes({},60)).toBe(60);
  expect(watchMinutes({intervalMinutes:null},60)).toBe(60);
  expect(watchMinutes({intervalMinutes:30},660)).toBe(30);
  expect(watchMinutes({intervalMinutes:0},60)).toBe(0);
  expect(nextWatchCheck(1000,30)).toBe(1801000);
  expect(nextWatchCheck(1000,0)).toBe(0);
});

it('tracks WB article, separates wallet and duty, never compares different WB variants or sources',()=>{
  const url='https://www.wildberries.ru/catalog/2066921922/detail.aspx';
  expect(watchTarget(url+'?tracking=private')).toMatchObject({id:'wb:2066921922',market:'Wildberries',url});
  const p:WbProduct={market:'Wildberries',id:'2066921922',url,title:'Fixture',source:'product',brand:null,price:49969,listingPrice:null,walletPrice:48969,originalPrice:85741,currency:'RUB',discountPercent:null,customsPayment:5486,customsApproximate:true,variantId:'1234',selectedOption:'512 ГБ',characteristics:[{name:'Вес с упаковкой, г',values:['750']}],promotions:[],sellerId:null,sellerName:null,sellerRating:null,rating:null,ratingsCount:null,questionsCount:null,delivery:null,warehouse:null,returnPolicy:null,description:null,detailsLevel:'summary',categories:[],brandUrl:null,imageUrls:[],originalBadge:null,variants:[],observedAt:new Date(1).toISOString()};
  const point=pricePoint(p,1,'browser');
  expect(point).toMatchObject({price:49969,wallet:48969,dutyRub:5486,customs:{scope:'international',weight:{kg:.75,kind:'gross'}},source:'browser',variantId:'1234'});
  expect(fell(point,{...point,wallet:48000})).toBe(true);
  expect(fell(point,{...point,price:49000})).toBe(false);
  expect(fell(point,{...point,price:49000,variantId:'5678'})).toBe(false);
  expect(fell(point,{...point,price:49000,source:'page'})).toBe(false);
});

it('recovers legacy failed schedules without deleting history or enabling paused items',()=>{
  const w:Watch={id:'ozon:123456',url:ozon,title:'Legacy watch',market:'Ozon',points:[],checked:1000,next:39601000,error:'NO_PRICE',notify:true};
  const fixed=recoverWatchSchedule(w,660);
  expect(fixed).toEqual({...w,failures:1,next:901000});
  expect(fixed.points).toBe(w.points);
  expect(recoverWatchSchedule({...w,intervalMinutes:0},660).next).toBe(w.next);
  expect(recoverWatchSchedule({...w,error:''},660).next).toBe(w.next);
  expect(recoverWatchSchedule({...w,failures:2},660).next).toBe(w.next);
});
