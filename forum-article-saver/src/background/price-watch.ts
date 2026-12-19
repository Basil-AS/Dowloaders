import {withMarketRequest} from '../core/marketplace-queue';
import { totalPricing,pricingText } from '../core/price-total';
import { androidRuntime } from '../core/platform-runtime';
import { renderWatchProduct } from './price-browser';
import { restricted,watchProductMatches,hasWatchPrice,WATCH_ERRORS,type WatchErrorCode } from '../core/price-watch-reader';
import { logDiagnostic } from '../core/diagnostics';
import { renderWbDocument } from '../core/wildberries-rendered';
import { customsInput, customsSnapshot } from '../core/customs';
import { getCbrRate } from './customs-rate';
import { browser } from 'wxt/browser';
import {watchRepository,type WatchRepository} from '../core/watch-storage';
import type {WatchMetadata} from '../core/price-history-store';
import {createSerialExecutor} from '../core/serial-executor';
import { fell, INTERVAL, pricePoint, WATCH_PREFIX, isWatchMinutes, watchMinutes, nextWatchCheck, retryWatchCheck, recoverWatchSchedule, appendObservation, watchTarget, watchOrigins, priceVariantKey, type Watch, type Product, type ObservationSource, type PricePoint } from '../core/price-watch';
import { authorizeRuntimeMessage, parseRuntimeMessage } from '../core/runtime-rpc';

const alarm='price-watch';
const key=(id:string)=>WATCH_PREFIX+id;
async function observedPoint(p:Product,at=Date.now(),source:ObservationSource='page'){
  const input=customsInput(p);
  const rate=input.automatic&&input.priceRub!=null?await getCbrRate():null;
  return pricePoint(p,at,source,rate);
}
const isGranted=async(url:string)=>{
  for(const origin of watchOrigins(url))if(await browser.permissions.contains({origins:[origin]}))return true;
  return false;
};
const safeError=(e:unknown)=>e instanceof Error&&WATCH_ERRORS.includes(e.message as WatchErrorCode)?e.message as WatchErrorCode:'UNAVAILABLE';
const sameWatch=(a:WatchMetadata|undefined,b:WatchMetadata)=>!!a&&a.id===b.id&&a.url===b.url&&a.instanceId===b.instanceId;
export function installPriceWatch(repo:WatchRepository=watchRepository){
  // Storage mutations only. Never hold this lock during navigation, DOM reads or CBR requests.
  const serial=createSerialExecutor();
  const getWatch=repo.metadata,readDefaultMinutes=repo.minutes;
  const networkTails=new Map<string,Promise<unknown>>();
  const jobs=new Map<string,Promise<void>>();
  const runCheck=(id:string,force=false)=>{
    const existing=jobs.get(id);
    if(existing)return existing;
    const market=id.startsWith('ozon:')?'Ozon':id.startsWith('ali:')?'AliExpress':id.startsWith('wb:')?'Wildberries':'unknown';
    const job=(networkTails.get(market)??Promise.resolve()).then(()=>withMarketRequest(market,true,()=>check(id,force)));
    const tail=job.catch(()=>{});networkTails.set(market,tail);
    void tail.then(()=>{if(networkTails.get(market)===tail)networkTails.delete(market);});
    jobs.set(id,job);
    void job.finally(()=>{if(jobs.get(id)===job)jobs.delete(id);}).catch(()=>{});
    return job;
  };
  async function check(id:string,force=false){
    const start=await serial(async()=>{
      const w=await getWatch(id);
      if(!w){if(force)throw Error('NO_WATCH');return null;}
      const minutes=watchMinutes(w,await readDefaultMinutes());
      if(!force&&(minutes===0||w.next>Date.now()))return null;
      if(force&&Date.now()-w.checked<15000&&!w.error)throw Error('CHECK_TOO_SOON');
      const blockedKey='priceBlock:'+w.market;
      const blocked=Number((await browser.storage.local.get(blockedKey))[blockedKey])||0;
      if(blocked>Date.now()){if(force)throw Error('MARKETPLACE_COOLDOWN');return null;}
      const at=Date.now(),taskId=crypto.randomUUID();
      await repo.update([{...w,checkingAt:at}]);
      return {w,at,taskId,blockedKey};
    });
    if(!start)return;
    const {w,at,taskId,blockedKey}=start;
    const site=watchTarget(w.url)?.market as 'Ozon'|'AliExpress'|'Wildberries'|undefined;
    const mobile=await androidRuntime();
    const source:ObservationSource=mobile?'page':'browser';
    const diagnostic={site:site??'Extension' as const,stage:'price-check' as const,item:w.id.split(':')[1],taskId,platform:mobile?'android' as const:'desktop' as const};
    void logDiagnostic({...diagnostic,code:'RUN'});
    const allowed=async()=>sameWatch(await getWatch(id),w)&&!(Number((await browser.storage.local.get(blockedKey))[blockedKey])>Date.now());
    let point:PricePoint|undefined,product:Product|undefined,error='',failureBlocked=false;
    try{
      const target=watchTarget(w.url);
      if(!target||target.id!==w.id||target.market!==w.market)throw Error('IDENTITY_MISMATCH');
      if(!await isGranted(w.url))throw Error('PERMISSION');
      if(w.market==='Wildberries'&&!mobile){
        const r=await renderWbDocument(w.url,allowed,false);
        const p=r.capture?.products[0];
        failureBlocked=!!r.blocked;
        if(!p||!watchProductMatches(w.url,p)||!hasWatchPrice(p))throw Error(r.error==='REDIRECT_OR_RESTRICTION'?'VERIFICATION':r.error??'NO_PRICE');
        product=p;
      }else{
        const r=await renderWatchProduct(w.url,allowed,mobile);
        failureBlocked=!!r.blocked;
        if(!r.product)throw Error(r.error);
        product=r.product;
      }
      if(!watchProductMatches(w.url,product)||!hasWatchPrice(product))throw Error('IDENTITY_MISMATCH');
      point=await observedPoint(product,Date.now(),source);
    }catch(e){error=safeError(e);}
    const saved=await serial(async()=>{
      if(failureBlocked||restricted(error)){
        const old=Number((await browser.storage.local.get(blockedKey))[blockedKey])||0;
        await browser.storage.local.set({[blockedKey]:Math.max(old,at+INTERVAL)});
      }
      const current=await getWatch(id);
      if(!current||!sameWatch(current,w))return null;
      const minutes=watchMinutes(current,await readDefaultMinutes());
      const failures=error?(current.failures??0)+1:0;
      let previous:PricePoint|undefined;
      const updated:WatchMetadata={...current,checked:at,checkingAt:undefined,error,failures,
        next:error?retryWatchCheck(at,minutes,failures):nextWatchCheck(at,minutes)};
      let count:number|undefined;
      if(point&&product){
        const history=await repo.read(id);
        if(!history||!sameWatch(history,w))return null;
        const variant=priceVariantKey(point);
        for(const candidate of history.points)if(candidate.source===point.source&&priceVariantKey(candidate)===variant&&candidate.at<=point.at&&(!previous||candidate.at>previous.at))previous=candidate;
        if(appendObservation(history.points,point).at(-1)===point)updated.title=product.title;
        count=(await repo.append(updated,point)).count;
      }else await repo.update([updated]);
      return {updated,previous,count};
    }).catch(e=>{void logDiagnostic({...diagnostic,code:'STORAGE_ERROR'});throw e;});
    void logDiagnostic({...diagnostic,code:saved?error?error as WatchErrorCode:'OK':'CANCELLED',durationMs:Date.now()-at,done:saved?.count});
    if(saved&&point&&saved.updated.notify&&fell(saved.previous,point)){
      try{if(await browser.permissions.contains({permissions:['notifications']})){
        await browser.notifications.create(key(id),{type:'basic',iconUrl:browser.runtime.getURL('/icons/96.png'),title:saved.updated.title,
          message:pricingText(totalPricing(point)).label+': '+pricingText(totalPricing(saved.previous!)).amount+' → '+pricingText(totalPricing(point)).amount});
      }}catch{/* Notification failures cannot stop other watches. */}
    }
    if(force&&error)throw Error(error);
  }
  let running=false;
  async function sweep(){
    if(running)return;
    running=true;
    try{
      const [blocks,fallback]=await Promise.all([browser.storage.local.get(['priceBlock:AliExpress','priceBlock:Ozon','priceBlock:Wildberries']),readDefaultMinutes()]);
      const at=Date.now();
      const due=await repo.due(at,8,w=>watchMinutes(w,fallback)!==0&&!(Number(blocks['priceBlock:'+w.market])>at));
      const groups=new Map<string,WatchMetadata[]>();
      for(const w of due){const group=groups.get(w.market)??[];group.push(w);groups.set(w.market,group);}
      await Promise.all([...groups.values()].map(async group=>{
        for(const [i,w] of group.entries()){
          if(i)await new Promise(r=>setTimeout(r,1000));
          await runCheck(w.id).catch(()=>{});
        }
      }));
    }catch{void logDiagnostic({site:'Extension',stage:'price-check',code:'STORAGE_ERROR'});}
    finally{running=false;}
  }
  async function schedule(){
    if(!await browser.alarms.get(alarm))await browser.alarms.create(alarm,{periodInMinutes:5});
    await serial(async()=>{
      const fallback=await readDefaultMinutes(),updates:WatchMetadata[]=[];
      for(const w of await repo.listMetadata()){
        if(jobs.has(w.id))continue;
        const recovered=recoverWatchSchedule(w,fallback);
        // A worker can be terminated mid-navigation. Clear the stale progress
        // marker; the due index still contains the original scheduled check.
        const next=recovered.checkingAt===undefined?recovered:{...recovered,checkingAt:undefined};
        if(next!==w)updates.push(next);
      }
      await repo.update(updates);
    });
    await sweep();
  }
  browser.alarms.onAlarm.addListener(a=>{if(a.name===alarm)return sweep();});
  browser.runtime.onStartup.addListener(schedule);
  browser.runtime.onInstalled.addListener(schedule);
  const initialized=schedule().catch(()=>{void logDiagnostic({site:'Extension',stage:'price-check',code:'STORAGE_ERROR'});});
  browser.runtime.onMessage.addListener((raw,sender,reply)=>{
    const msg=parseRuntimeMessage('priceWatch',raw);
    if(!msg||!authorizeRuntimeMessage('priceWatch',msg,sender,browser.runtime.getURL('/'),browser.runtime.id))return;
    if(msg.action==='customs-rate'||msg.action==='customs-preview'){
      void(async()=>{
        if(msg.action==='customs-rate')return {rate:await getCbrRate(msg.refresh===true)};
        const p=msg.product as Product;
        if(!p||!watchTarget(p.url))throw Error('NO_PRODUCT');
        const input=customsInput(p);
        return {customs:customsSnapshot(input,input.automatic&&input.priceRub!=null?await getCbrRate():null)};
      })().then(reply,()=>reply({error:'CUSTOMS_UNAVAILABLE'}));return true;
    }
    const run=async()=>{
      if(msg.action==='check-now'){
        if(typeof msg.id!=='string')throw Error('NO_WATCH');
        await runCheck(msg.id,true);return;
      }
      if(msg.action==='add'||msg.action==='snapshot'){
        const p=msg.product as Product,t=p&&watchTarget(p.url);
        if(!t||!await isGranted(t.url))throw Error('PERMISSION');
        if(!watchProductMatches(t.url,p)||!hasWatchPrice(p))throw Error('NO_PRICE');
        const before=await getWatch(t.id),at=Date.now();
        if(msg.action==='add'&&before)return;
        if(msg.action==='snapshot'&&!before)throw Error('NO_WATCH');
        const point=await observedPoint(p,at);
        await serial(async()=>{
          const existing=await getWatch(t.id);
          if(msg.action==='snapshot'){
            if(!existing||!before||!sameWatch(existing,before))throw Error('NO_WATCH');
            const history=await repo.read(t.id);
            if(!history||!sameWatch(history,existing))throw Error('NO_WATCH');
            const points=appendObservation(history.points,point);
            // Manual readings do not clear a marketplace cooldown or postpone automatic checks.
            await repo.append({...existing,title:points.at(-1)===point?p.title:existing.title},point);
          }else if(!existing){
            const w:Watch={...t,title:p.title,points:[point],next:0,checked:point.at,error:'',notify:false,instanceId:crypto.randomUUID()};
            await repo.add(w);
          }
        });
        void logDiagnostic({site:t.market as 'Ozon'|'AliExpress'|'Wildberries',stage:'capture',code:'OK',item:t.id.split(':')[1]});
        return;
      }
      await serial(async()=>{
        if(msg.action==='default-interval'){
          const minutes=msg.minutes;
          if(!isWatchMinutes(minutes))throw Error('INVALID_INTERVAL');
          const previous=await readDefaultMinutes();
          if(minutes===previous)return;
          const updates:WatchMetadata[]=[];
          for(const w of await repo.listMetadata()){
            const next=watchMinutes(w,minutes);
            if(next!==watchMinutes(w,previous))updates.push({...w,next:nextWatchCheck(w.checked,next)});
          }
          // The setting and inherited schedules commit together, without
          // touching any price observations.
          await repo.update(updates,minutes);
        }else if(msg.action==='item-interval'){
          const minutes=msg.minutes;
          if(minutes!==null&&!isWatchMinutes(minutes))throw Error('INVALID_INTERVAL');
          if(typeof msg.id!=='string')throw Error('NO_WATCH');
          const w=await getWatch(msg.id);
          if(!w)throw Error('NO_WATCH');
          const fallback=await readDefaultMinutes(),updated:WatchMetadata={...w,intervalMinutes:minutes};
          const next=watchMinutes(updated,fallback);
          if(next!==watchMinutes(w,fallback))updated.next=nextWatchCheck(w.checked,next);
          await repo.update([updated]);
        }else{
          if(typeof msg.id!=='string')throw Error('NO_WATCH');
          if(msg.action==='remove'){await repo.remove(msg.id);return;}
          if(msg.action!=='notify')throw Error('UNKNOWN_ACTION');
          const w=await getWatch(msg.id);
          if(!w)return;
          await repo.update([{...w,notify:msg.enabled===true}]);
        }
      });
    };
    void run().then(()=>reply({ok:true}),e=>reply({error:String(e)}));return true;
  });
  return initialized;
}
