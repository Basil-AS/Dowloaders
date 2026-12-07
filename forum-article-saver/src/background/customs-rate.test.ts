import { expect,it,vi } from 'vitest';
vi.mock('wxt/browser',()=>({browser:{storage:{local:{get:async()=>({}),set:async()=>{}}}}}));
import { fetchCbrRate, fetchCustomsRate } from './customs-rate';
it('requests the official dated XML without credentials and fails closed on bad responses',async()=>{
  const at=Date.parse('2026-12-07T21:15:00Z');
  const xml='<ValCurs Date="08.12.2026"><Valute><CharCode>EUR</CharCode><Nominal>1</Nominal><Value>100,12</Value></Valute></ValCurs>';
  const fetcher=vi.fn<typeof fetch>(async()=>new Response(xml));
  expect(await fetchCbrRate(fetcher,at)).toMatchObject({rubPerEur:100.12,requestDate:'2026-12-08'});
  expect(fetcher).toHaveBeenCalledWith('https://www.cbr.ru/scripts/XML_daily.asp?date_req=08%2F12%2F2026',expect.objectContaining({credentials:'omit',redirect:'error'}));
  expect(await fetchCbrRate(async()=>new Response('',{status:503}),at)).toBeNull();
  expect(await fetchCbrRate(async()=>new Response('x'.repeat(256001)),at)).toBeNull();
  expect(await fetchCbrRate(async()=>{throw Error('offline');},at)).toBeNull();
});

it('falls back to bounded JSON only when the official endpoint fails',async()=>{
  const at=Date.parse('2026-12-08T14:00:00Z');
  const xml='<ValCurs Date="08.12.2026"><Valute><CharCode>EUR</CharCode><Nominal>1</Nominal><Value>100,12</Value></Valute></ValCurs>';
  const mirror=JSON.stringify({Date:'2026-12-09T00:00:00+03:00',PreviousDate:'2026-12-08T00:00:00+03:00',Timestamp:'2026-12-08T16:30:00+03:00',Valute:{EUR:{CharCode:'EUR',Nominal:1,Value:101.23,Previous:100.12}}});
  const direct=vi.fn<typeof fetch>(async()=>new Response(xml));
  expect(await fetchCustomsRate(direct,at)).toMatchObject({rubPerEur:100.12,source:'cbr'});
  expect(direct).toHaveBeenCalledTimes(1);
  const fallback=vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('',{status:503})).mockResolvedValueOnce(new Response(mirror));
  expect(await fetchCustomsRate(fallback,at)).toMatchObject({rubPerEur:100.12,effectiveDate:'2026-12-08',provider:'cbr-xml-daily'});
  expect(fallback).toHaveBeenCalledTimes(2);
  expect(fallback.mock.calls[1]).toEqual(['https://www.cbr-xml-daily.ru/daily_json.js',expect.objectContaining({credentials:'omit',redirect:'error'})]);
  expect(await fetchCustomsRate(async()=>new Response('<html>error</html>'),at)).toBeNull();
});
