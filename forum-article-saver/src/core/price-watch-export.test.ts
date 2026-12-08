import { expect,it } from 'vitest';
import { exportPriceHistoryCsv,exportPriceHistoryJson } from './price-watch-export';
import { totalPricing } from './price-total';
import type { Watch } from './price-watch';
import { RU_CUSTOMS_RULES } from './customs';
const watch:Watch={id:'ozon:123',market:'Ozon',url:'https://www.ozon.ru/product/item-123/',title:' =HYPERLINK("bad","bad")',checked:0,next:0,error:'',notify:false,
  points:[{at:0,source:'page',price:30000,currency:'RUB',original:32000,card:29000,coupon:null,discount:6,dutyRub:2200,dutyApproximate:true,offer:'Sale, today',terms:['A "quoted" offer'],customs:{
    scope:'international',priceRub:30000,weight:{kg:.75,kind:'gross',label:'Вес, кг'},
    rate:{rubPerEur:100,effectiveDate:'2026-12-08',requestDate:'2026-12-08',source:'cbr',provider:'cbr-xml-daily',fetchedAt:0},
    estimate:{amountRub:2189,lowerBound:false,feeRub:689,dutyEur:15,rulesVersion:RU_CUSTOMS_RULES.version}
  }}]};
it('keeps observations and original nested metadata intact in JSON',()=>{
  const exported=JSON.parse(exportPriceHistoryJson([watch],60,0));
  expect(exported).toEqual({schemaVersion:1,exportedAt:'1970-01-01T00:00:00.000Z',defaultIntervalMinutes:60,items:[{...watch,points:watch.points.map(p=>({pricing:totalPricing(p),...p}))}]});
});
it('exports one UTF-8 CSV row per observation, blanks absent values, escapes spreadsheet formulas and quotes',()=>{
  const csv=exportPriceHistoryCsv([watch,{...watch,id:'ozon:456',points:[{...watch.points[0]!,price:0,customs:undefined,dutyRub:0,dutyApproximate:false}]}]);
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  expect(csv.split('\r\n')).toHaveLength(4);
  expect(csv).toContain(`"' =HYPERLINK(""bad"",""bad"")"`);
  expect(csv).toContain('30000,32000,29000,,6,2200,true,2189,false,689,15');
  expect(csv).toContain('"gross","Вес, кг",100,"2026-12-08","2026-12-08","cbr","cbr-xml-daily"');
  expect(csv).toContain('"Sale, today"');
  expect(csv).toContain('0,32000,29000,,6,0,false,,,,');
});
