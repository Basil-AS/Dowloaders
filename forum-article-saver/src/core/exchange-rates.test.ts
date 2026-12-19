import {describe,expect,it} from 'vitest';
import {parsePreviewTable,parseExchangeXml,parseExchangeMirror,rubleEquivalent,validExchangeRates} from './exchange-rates';
import {customsRateFromTable} from './customs';
const day='2026-12-08';
const xml='<ValCurs Date="08.12.2026"><Valute><CharCode>EUR</CharCode><Nominal>1</Nominal><Value>100,12</Value></Valute><Valute><CharCode>AED</CharCode><Nominal>10</Nominal><Value>250,00</Value></Valute><Valute><CharCode>USD</CharCode><Nominal>1</Nominal><Value>91,25</Value></Valute><Valute><CharCode>JPY</CharCode><Nominal>100</Nominal><Value>60,00</Value></Valute></ValCurs>';
describe('shared exchange table',()=>{
  it('normalizes nominal, converts without mutating original values or exporting the table to customs',()=>{
    const t=parseExchangeXml(xml,day,1000)!;
    expect(t.rates).toEqual({EUR:100.12,AED:25,USD:91.25,JPY:.6});
    const p={price:2499,currency:'AED'};
    expect(rubleEquivalent(p.price,p.currency,t,day)).toBe(62475);
    expect(p).toEqual({price:2499,currency:'AED'});
    expect(customsRateFromTable(t)).toEqual({rubPerEur:100.12,effectiveDate:day,requestDate:day,fetchedAt:1000,source:'cbr'});
    expect(rubleEquivalent(0,'JPY',t,day)).toBe(0);
    expect(rubleEquivalent(12,'RUB',t,day)).toBeNull();
    expect(rubleEquivalent(12,'XYZ',t,day)).toBeNull();
    expect(rubleEquivalent(12,null,t,day)).toBeNull();
    expect(rubleEquivalent(-1,'AED',t,day)).toBeNull();
    expect(rubleEquivalent(12,'AED',t,'2026-12-09')).toBeNull();
  });
  it('rejects invalid dates, entities and duplicate quotes rather than guessing',()=>{
    expect(parseExchangeXml(xml,'2026-12-07')).toBeNull();
    expect(parseExchangeXml(xml,'2027-01-30')).toBeNull();
    expect(parseExchangeXml('<!DOCTYPE x>'+xml,day)).toBeNull();
    const duplicate=xml.replace('</ValCurs>','<Valute><CharCode>AED</CharCode><Nominal>1</Nominal><Value>99</Value></Valute></ValCurs>');
    expect(parseExchangeXml(duplicate,day)?.rates.AED).toBeUndefined();
    expect(validExchangeRates({rates:{AED:0}},day)).toBe(false);
  });
  it('does not use announced future values or infer a previous nominal',()=>{
    const at=Date.parse('2026-12-08T14:00:00Z');
    const mirror={Date:'2026-12-09T00:00:00+03:00',PreviousDate:'2026-12-08T00:00:00+03:00',Timestamp:'2026-12-08T16:30:00+03:00',Valute:{EUR:{CharCode:'EUR',Nominal:1,Value:101,Previous:100},AED:{CharCode:'AED',Nominal:1,Value:26,Previous:25},JPY:{CharCode:'JPY',Nominal:100,Value:60,Previous:59}}};
    expect(parseExchangeMirror(JSON.stringify(mirror),day,at)?.rates).toEqual({EUR:100,AED:25});
    expect(parseExchangeMirror(JSON.stringify(mirror),'2026-12-09',at)?.rates).toEqual({EUR:101,AED:26,JPY:.6});
  });
});

describe('indicative previews',()=>{
  const at=Date.parse(day+'T14:00:00Z');
  it('inverts RUB base rates and excludes them from customs calculations',()=>{
    const raw=JSON.stringify([{base:'RUB',quote:'AED',date:day,rate:.04},{base:'RUB',quote:'EUR',date:day,rate:.01}]);
    const table=parsePreviewTable(raw,'frankfurter',at);
    expect(rubleEquivalent(4299,'AED',table,day)).toBe(107475);
    expect(customsRateFromTable(table)).toBeNull();
    expect(parsePreviewTable(raw.replaceAll(day,'2026-12-09'),'frankfurter',at)).toBeNull();
    expect(parsePreviewTable(raw.replaceAll(day,'2026-11-09'),'frankfurter',at)).toBeNull();
    expect(parsePreviewTable(raw.replaceAll('RUB','USD'),'frankfurter',at)).toBeNull();
  });
  it('rejects stale timestamps, incorrect base currencies and bad envelopes',()=>{
    const data={result:'success',base_code:'RUB',rates:{RUB:1,AED:.04},time_last_update_unix:at/1000};
    const parse=(patch:object)=>parsePreviewTable(JSON.stringify({...data,...patch}),'exchange-rate-api',at);
    expect(parse({})?.rates.AED).toBe(25);
    expect(parse({time_last_update_unix:at/1000-180000})).toBeNull();
    expect(parse({base_code:'USD'})).toBeNull();
    expect(parse({result:'error'})).toBeNull();
    expect(parse({rates:{RUB:1,AED:0}})).toBeNull();
  });
});
