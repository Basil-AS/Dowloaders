import { expect,it,vi } from 'vitest';
vi.mock('wxt/browser',()=>({browser:{storage:{local:{get:async()=>({}),set:async()=>{}}}}}));
import { fetchCbrRate } from './customs-rate';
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
