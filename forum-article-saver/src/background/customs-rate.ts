import { browser } from 'wxt/browser';
import { CBR_DAILY, moscowDate, parseCbrRate, validRate, type CustomsRate } from '../core/customs';

const KEY = 'customs:cbr-rate';
let inflight: Promise<CustomsRate | null> | null = null;
let failedUntil = 0;

/** At most one shared request per Moscow date; no product data, account or tokens leave the browser. */
export async function fetchCbrRate(fetcher: typeof fetch = fetch, at = Date.now()): Promise<CustomsRate | null> {
  const requestDate = moscowDate(at);
  const url = CBR_DAILY + '?date_req=' + encodeURIComponent(requestDate.split('-').reverse().join('/'));
  try {
    const res = await fetcher(url,{credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
    if (!res.ok || !res.body) return null;
    const reader = res.body.getReader(), decoder = new TextDecoder('windows-1251');
    let xml = '', size = 0;
    try {
      for (;;) {
        const {done,value} = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 256000) { await reader.cancel(); return null; }
        xml += decoder.decode(value,{stream:true});
      }
      xml += decoder.decode();
    } finally { reader.releaseLock(); }
    return parseCbrRate(xml,requestDate,at);
  } catch { return null; }
}
export async function getCbrRate(): Promise<CustomsRate | null> {
  const now=Date.now(), date=moscowDate(now);
  try {
    const saved=(await browser.storage.local.get(KEY))[KEY] as CustomsRate | undefined;
    if (validRate(saved,date)) return saved;
  } catch { /* a storage failure must not block a price observation */ }
  if (failedUntil>now) return null;
  if (!inflight) inflight=(async()=>{
    const rate=await fetchCbrRate();
    if (rate) {
      try { await browser.storage.local.set({[KEY]:rate}); } catch { /* best effort cache */ }
    } else failedUntil=Date.now()+5*60000;
    return rate;
  })().finally(()=>{inflight=null;});
  const result=await inflight;
  return validRate(result,date) ? result : null;
}
