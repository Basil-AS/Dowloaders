import { totalPricing,pricingText } from '../core/price-total';
import { androidRuntime } from '../core/platform-runtime';
import { readWbTab } from '../core/pipeline';
import { renderWbDocument } from '../core/wildberries-rendered';
import { customsInput, customsSnapshot } from '../core/customs';
import { getCbrRate } from './customs-rate';
import { browser } from 'wxt/browser';
import { DOMParser as WorkerParser } from 'linkedom/worker';
import { parseOzonProduct } from '../core/ozon';
import { parseAliProduct } from '../core/aliexpress';
import { listWatches } from '../core/watch-storage';
import { fell, INTERVAL, pricePoint, WATCH_PREFIX, WATCH_INTERVAL_KEY, defaultWatchMinutes, isWatchMinutes, watchMinutes, nextWatchCheck, watchTarget, type Watch, type Product, type ObservationSource } from '../core/price-watch';

const alarm = 'price-watch';
const key = (id: string) => WATCH_PREFIX + id;
async function readDefaultMinutes(){return defaultWatchMinutes((await browser.storage.local.get(WATCH_INTERVAL_KEY))[WATCH_INTERVAL_KEY]);}
async function getWatch(id: string): Promise<Watch | undefined> {
  return (await browser.storage.local.get(key(id)))[key(id)] as Watch | undefined;
}
async function readProduct(url: string) {
  const res = await fetch(url, { credentials: 'omit', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw Error('HTTP ' + res.status);
  if (!res.headers.get('content-type')?.includes('text/html') || !res.body) throw Error('HTML');
  const reader = res.body.getReader(), decoder = new TextDecoder();
  let html = '', size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8_000_000) { await reader.cancel(); throw Error('HTML > 8 MB'); }
      html += decoder.decode(value, {stream:true});
    }
  } finally { reader.releaseLock(); }
  html += decoder.decode();
  if (/"action"\s*:\s*"captcha"/i.test(html) && html.length < 64000) throw Error('VERIFICATION');
  const doc = new WorkerParser().parseFromString(html, 'text/html') as unknown as Document;
  const u = new URL(url);
  const p = parseAliProduct(doc,u) ?? parseOzonProduct(doc,u);
  if (!p || watchTarget(p.url)?.id !== watchTarget(url)?.id ||
      p.price == null && ('cardPrice' in p ? p.cardPrice : p.couponPrice) == null) throw Error('NO_PRICE');
  return p;
}

async function observedPoint(p: Product, at = Date.now(), source: ObservationSource = 'page') {
  const input=customsInput(p);
  const rate=input.automatic && input.priceRub != null ? await getCbrRate() : null;
  return pricePoint(p,at,source,rate);
}

export function installPriceWatch() {
  let pending = Promise.resolve();
  function serial<T>(work: () => Promise<T>) {
    const next = pending.then(work);
    pending = next.then(() => {}, () => {});
    return next;
  }
  async function check(id: string) {
    const w = await getWatch(id);
    if (!w || w.next > Date.now()) return;
    const minutes=watchMinutes(w,await readDefaultMinutes());
    if(minutes===0)return;
    const origin = new URL(w.url).origin;
    const blockedKey = 'priceBlock:' + w.market;
    const blocked = Number((await browser.storage.local.get(blockedKey))[blockedKey]) || 0;
    if (blocked > Date.now()) return;
    const at = Date.now();
    const mobile=await androidRuntime();
    const source:ObservationSource=w.market==='Wildberries'?(mobile?'page':'browser'):'public';
    let previous:Watch['points'][number]|undefined;
    let drop = false;
    try {
      if (!await browser.permissions.contains({ origins: [origin+'/*'] })) throw Error('PERMISSION');
      let p:Product;
      if(w.market==='Wildberries'){
        // On Android the engine may suspend inactive tabs. Never manufacture
        // a price check from an unloaded helper; use the open matching card.
        let r:Awaited<ReturnType<typeof renderWbDocument>>;
        if(mobile){
          const tabs=await browser.tabs.query({active:true});
          const tab=tabs.find(t=>t.id!=null&&!t.discarded&&t.status==='complete'&&watchTarget(t.url??'')?.id===w.id);
          if(tab?.id==null)throw Error('OPEN_CARD_REQUIRED');
          r=await readWbTab(tab.id,false,undefined,false,w.url);
        }else r=await renderWbDocument(w.url,async()=>true,false);
        const product=r.capture?.products[0];
        if(!product||product.source!=='product'||watchTarget(product.url)?.id!==w.id||(product.price==null&&product.walletPrice==null))throw Error(r.error??'NO_PRICE');
        p=product;
      }else p=await readProduct(w.url);
      const point = await observedPoint(p,at,source);
      previous=w.points.slice().reverse().find(x=>x.source===source&&x.variantId===point.variantId&&x.selectedOption===point.selectedOption);
      drop = fell(previous,point);
      w.points.push(point);
      w.points = w.points.slice(-180);
      w.title = p.title;
      w.error = '';
    } catch (e) {
      w.error = e instanceof Error ? e.message : 'FETCH';
      if (w.error === 'VERIFICATION' || /^HTTP (401|403|429)$/.test(w.error)) await browser.storage.local.set({[blockedKey]:at+INTERVAL});
    }
    if(w.error!=='OPEN_CARD_REQUIRED')w.checked=at;
    w.next = nextWatchCheck(at,minutes);
    await browser.storage.local.set({[key(id)]:w});
    if (drop && w.notify && await browser.permissions.contains({permissions:['notifications']})) {
      const last = w.points.at(-1)!;
      await browser.notifications.create(key(id),{ type:'basic', iconUrl:browser.runtime.getURL('/icons/96.png'),
        title:w.title, message:pricingText(totalPricing(last)).label+': '+pricingText(totalPricing(previous!)).amount+' → '+pricingText(totalPricing(last)).amount });
    }
  }
  let running = false;
  async function sweep() {
    if (running) return;
    running = true;
    try {
      const watches = await listWatches();
      const blocks = await browser.storage.local.get(['priceBlock:AliExpress','priceBlock:Ozon','priceBlock:Wildberries',WATCH_INTERVAL_KEY]);
      const fallback=defaultWatchMinutes(blocks[WATCH_INTERVAL_KEY]);
      const due = watches.filter(w => watchMinutes(w,fallback)!==0 && w.next <= Date.now() && !(Number(blocks['priceBlock:'+w.market]) > Date.now()))
        .sort((a,b) => a.next-b.next).slice(0,8);
      for (const [i,w] of due.entries()) {
        if (i) await new Promise(resolve => setTimeout(resolve,2000));
        await serial(() => check(w.id));
      }
    } finally { running = false; }
  }
  async function schedule() {
    if (!await browser.alarms.get(alarm)) await browser.alarms.create(alarm,{periodInMinutes:5});
    await sweep();
  }
  browser.alarms.onAlarm.addListener(a => { if (a.name === alarm) return sweep(); });
  browser.runtime.onStartup.addListener(schedule);
  browser.runtime.onInstalled.addListener(schedule);
  void schedule();
  browser.runtime.onMessage.addListener((msg,sender,reply) => {
    if (msg?.type !== 'price-watch' || !sender.url?.startsWith(browser.runtime.getURL('/'))) return;
    if (msg.action === 'customs-rate' || msg.action === 'customs-preview') {
      void (async () => {
        if (msg.action === 'customs-rate') return {rate:await getCbrRate(msg.refresh===true)};
        const p=msg.product as Product;
        if (!p || !watchTarget(p.url)) throw Error('NO_PRODUCT');
        const input=customsInput(p);
        return {customs:customsSnapshot(input,input.automatic && input.priceRub != null ? await getCbrRate() : null)};
      })().then(reply,()=>reply({error:'CUSTOMS_UNAVAILABLE'}));
      return true;
    }
    serial(async () => {
      if(msg.action==='default-interval'){
        const minutes=msg.minutes;
        if(!isWatchMinutes(minutes))throw Error('INVALID_INTERVAL');
        const previous=await readDefaultMinutes();
        if(minutes===previous)return;
        const values:Record<string,unknown>={[WATCH_INTERVAL_KEY]:minutes};
        // One serialized write, preserving all observations and rate-limit blocks.
        for(const w of await listWatches()){
          const next=watchMinutes(w,minutes);
          if(next!==watchMinutes(w,previous))values[key(w.id)]={...w,next:nextWatchCheck(w.checked,next)};
        }
        await browser.storage.local.set(values);
      }else if(msg.action==='item-interval'){
        const minutes=msg.minutes;
        if(minutes!==null&&!isWatchMinutes(minutes))throw Error('INVALID_INTERVAL');
        if(typeof msg.id!=='string')throw Error('NO_WATCH');
        const w=await getWatch(msg.id);
        if(!w)throw Error('NO_WATCH');
        const fallback=await readDefaultMinutes();
        const updated:Watch={...w,intervalMinutes:minutes};
        const next=watchMinutes(updated,fallback);
        if(next!==watchMinutes(w,fallback))updated.next=nextWatchCheck(w.checked,next);
        await browser.storage.local.set({[key(w.id)]:updated});
      }else if (msg.action === 'add' || msg.action === 'snapshot') {
        const p = msg.product as Product;
        const t = watchTarget(p.url);
        if (!t || !await browser.permissions.contains({origins:[new URL(t.url).origin+'/*']})) throw Error('PERMISSION');
        const existing = await getWatch(t.id);
        if (msg.action === 'add' && existing) return;
        const point = await observedPoint(p);
        const hasPrice = [point.price,point.card,point.coupon,point.wallet].some(v=>v!=null);
        if (msg.action === 'snapshot') {
          if (!existing || !hasPrice) throw Error('NO_PRICE');
          existing.points = [...existing.points,point].slice(-180);
          existing.title = p.title;
          await browser.storage.local.set({[key(t.id)]:existing});
          return;
        }
        if (existing) return;
        const w: Watch = {...t,title:p.title,points:hasPrice?[point]:[],next:0,
          checked:point.at,error:hasPrice?'':'NO_PRICE',notify:false};
        await browser.storage.local.set({[key(t.id)]:w});
      } else {
        const w = await getWatch(msg.id);
        if (!w) return;
        if (msg.action === 'remove') await browser.storage.local.remove(key(w.id));
        if (msg.action === 'notify') await browser.storage.local.set({[key(w.id)]:{...w,notify:msg.enabled === true}});
      }
    }).then(()=>reply({ok:true}),e=>reply({error:String(e)}));
    return true;
  });
}
