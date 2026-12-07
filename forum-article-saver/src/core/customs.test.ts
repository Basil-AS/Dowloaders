import { describe,expect,it } from 'vitest';
import { customsWeight,customsInput,customsSnapshot,parseCbrRate,parseCbrMirrorRate,moscowDate,estimateRuCustomsPayment } from './customs';
import { parseOzonProduct } from './ozon';
import { parseAliProduct } from './aliexpress';
import { pricePoint } from './price-watch';
import { DOMParser as WorkerParser } from 'linkedom/worker';
const date='2026-12-08';
const xml='<ValCurs Date="08.12.2026"><Valute ID="R01239"><CharCode>EUR</CharCode><Nominal>1</Nominal><Value>100,0000</Value></Valute></ValCurs>';
const rate=parseCbrRate(xml,date,1000)!;
const dom=(body:string)=>new WorkerParser().parseFromString('<html><body>'+body+'</body></html>','text/html') as unknown as Document;
describe('common customs model',()=>{
  it('uses only named weight values and distinguishes product and gross',()=>{
    expect(customsWeight([{name:'Вес, г',values:['500']},{name:'Вес с упаковкой, кг',values:['0,75']}])).toEqual({kg:.75,kind:'gross',label:'Вес с упаковкой, кг'});
    expect(customsWeight([{name:'Package weight',value:'1.2 kg'}])?.kg).toBe(1.2);
    expect(customsWeight([{name:'Вес товара',value:'200 г'}])).toMatchObject({kg:.2,kind:'product'});
    expect(customsWeight([{name:'Вес, г',value:'500 кг'}])).toBeNull();
    expect(customsWeight([{name:'Вес, кг',values:['1','2']}])).toBeNull();
    expect(customsWeight([{name:'Ёмкость',value:'200 г'},{name:'Вес',value:'200'},{name:'Вес упаковки',value:'200 г'},{name:'Вес товара',value:'100-200 г'}])).toBeNull();
  });
  it('validates daily CBR XML and dates and normalizes currency nominal',()=>{
    expect(rate).toMatchObject({rubPerEur:100,effectiveDate:date,requestDate:date,source:'cbr'});
    expect(parseCbrRate(xml.replace('<Nominal>1','<Nominal>2'),date)?.rubPerEur).toBe(50);
    expect(parseCbrRate(xml,'2026-12-07')).toBeNull();
    expect(parseCbrRate(xml,'2027-01-30')).toBeNull();
    expect(parseCbrRate(xml.replace('EUR','USD'),date)).toBeNull();
    expect(parseCbrRate(xml.replace('100,0000','0'),date)).toBeNull();
    expect(parseCbrRate('<!DOCTYPE x>'+xml,date)).toBeNull();
    expect(moscowDate(Date.parse('2026-12-07T21:15:00Z'))).toBe(date);
  });
  it('extracts Ozon gross weight from structured characteristics and stores quote separately',()=>{
    const schema={'@type':'Product',sku:'123456',name:'Phone',offers:{price:30000,priceCurrency:'RUB'},additionalProperty:[{name:'Вес с упаковкой, г',value:'750'}]};
    const p=parseOzonProduct(dom('<script type="application/ld+json">'+JSON.stringify(schema)+'</script><div data-widget="webIconWithText"><a href="/modal/customs-duty?product_id=123456">≈ 2200 ₽ доплата за таможенный платёж</a></div>'),new URL('https://www.ozon.ru/product/phone-123456/'))!;
    const point=pricePoint(p,1000,'public',rate);
    expect(point).toMatchObject({price:30000,dutyRub:2200,customs:{weight:{kg:.75,kind:'gross'},rate:{rubPerEur:100},estimate:{amountRub:2189,lowerBound:false}}});
    const old=JSON.stringify(point);
    pricePoint(p,2000,'public',{...rate,rubPerEur:90});
    expect(JSON.stringify(point)).toBe(old);
    expect(pricePoint({...p,customsPayment:null,globalDelivery:null},1000,'public',rate).customs?.estimate).toBeNull();
  });
  it('extracts AliExpress weight from the real named characteristic shape, only estimates conditionally without origin',()=>{
    const widget={widgets:[{widgetId:'bx/GlowAsyncProductContextWidget/1',props:{id:'123456',activeSkuId:'22',name:'Phone'}}]};
    const p=parseAliProduct(dom('<script id="__AER_DATA__" type="application/json">'+JSON.stringify(widget)+'</script>'+
      '<div class="HazeProductPrice_SnowPrice__container__x"><span class="HazeProductPrice_SnowPrice__mainM__x">30 000 ₽</span></div>'+
      '<div class="HazeProductCharacteristics_ProductCharacteristicsItem__item__x"><div class="HazeProductCharacteristics_ProductCharacteristicsItem__nameContainer__x"><span class="HazeProductCharacteristics_ProductCharacteristicsItem__name__x">Вес товара</span></div><div>500 г</div></div>'),
      new URL('https://aliexpress.ru/item/123456.html?sku_id=22'))!;
    expect(pricePoint(p,1000,'page',rate)).toMatchObject({dutyRub:null,customs:{scope:'unknown',weight:{kg:.5,kind:'product'},estimate:{amountRub:2189,lowerBound:true}}});
    expect(customsInput({...p,selectedOptions:[{name:'Отправка из',value:'Россия'}]}).automatic).toBe(false);
    expect(customsSnapshot(customsInput(p),null).estimate).toBeNull();
    expect(customsSnapshot(customsInput({...p,characteristics:[]}),rate).estimate).toMatchObject({amountRub:2189,lowerBound:true});
    const newRate={...rate,requestDate:'2027-01-01',effectiveDate:'2027-01-01'};
    expect(customsSnapshot(customsInput(p),newRate).estimate).toBeNull();
    expect(estimateRuCustomsPayment(21000,100,40)?.totalRub).toBe(2489);
  });
});

it('uses the applicable CBR mirror rate rather than tomorrow’s announced value',()=>{
  const at=Date.parse('2026-12-08T14:00:00Z');
  const data={Date:'2026-12-09T00:00:00+03:00',PreviousDate:'2026-12-08T00:00:00+03:00',Timestamp:'2026-12-08T16:30:00+03:00',Valute:{EUR:{CharCode:'EUR',Nominal:1,Value:101.25,Previous:100.25}}};
  const parse=(d:unknown,day=date)=>parseCbrMirrorRate(JSON.stringify(d),day,at);
  expect(parse(data)).toMatchObject({rubPerEur:100.25,effectiveDate:date,source:'cbr',provider:'cbr-xml-daily'});
  expect(parse(data,'2026-12-09')?.rubPerEur).toBe(101.25);
  expect(parse({...data,Date:'2026-12-10T00:00:00+03:00'})).toBeNull();
  expect(parse({...data,Timestamp:'2026-12-01T00:00:00+03:00'})).toBeNull();
  expect(parse({...data,PreviousDate:'2026-12-09T00:00:00+03:00'})).toBeNull();
  expect(parse({...data,Valute:{EUR:{...data.Valute.EUR,Previous:'100.25'}}})).toBeNull();
  expect(parseCbrMirrorRate('callback('+JSON.stringify(data)+')',date,at)).toBeNull();
});
