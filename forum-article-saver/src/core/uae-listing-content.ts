import {recordingSignal} from './recording-signal';
import {yandexCardId,yandexDetailError} from './yandex-market';
import { browser } from 'wxt/browser';
import { scanUaeListing,uaeListingMarket,uaeProductKey,readUaePage,type UaeMarketId,type UaeProduct } from './uae-marketplaces';

import type {UaeCaptureMode} from './uae-session-model';

export function createUaeListingWatcher(){
  let stop=()=>{};
  return {stop:()=>stop(),watch(sessionId:string,market:UaeMarketId,mode:UaeCaptureMode='auto'){
    stop();let stopped=false,busy=false,timer:ReturnType<typeof setTimeout>|undefined,interval:ReturnType<typeof setInterval>|undefined;
    const seen=new Set<string>(),seenCards=new Set<string>();
    const scan=async()=>{
      if(stopped||busy)return;
      const current=uaeListingMarket(location.href),card=market==='lavka'?uaeProductKey(location.href,market):null;
      if(current!==market&&!card){stop();return;}
      const url=location.origin+location.pathname;busy=true;
      try{
        if(card){
          if(seenCards.has(card))return;
          const product=readUaePage(document,location.href)?.products.find(p=>p.source==='product'&&uaeProductKey(p.url,market)===card);
          if(!product)return;
          const response=await browser.runtime.sendMessage({type:'fas/uae-visited',sessionId,market,product}) as {accepted?:boolean}|undefined;
          if(response?.accepted)seenCards.add(card);
          return;
        }
        if(mode==='manual')return;
        const candidates=scanUaeListing(document,location.href,seen);
        if(!candidates.length)return;
        const response=await browser.runtime.sendMessage({type:'fas/uae-candidates',sessionId,market,sourceUrl:url,candidates}) as {accepted?:string[]}|undefined;
        for(const key of response?.accepted??[])seen.add(key);
      }catch{/* Retry after later rendering or scrolling if the background is restarting. */}
      finally{busy=false;}
    };
    const schedule=()=>{if(stopped||timer)return;timer=setTimeout(()=>{timer=undefined;void scan();},350);};
    const observer=new MutationObserver(schedule);observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true});
    const changed=(changes:Record<string,{newValue?:unknown}>,area:string)=>{
      if(area!=='local')return;
      const change=changes[recordingSignal('uaeSession:'+market)];if(!change)return;
      const record=change.newValue as {id?:string;active?:boolean;paused?:boolean;listingEnabled?:boolean;sourceTabId?:number}|undefined;
      const previous=(change as {oldValue?:{sourceTabId?:number}}).oldValue;
      if(!record||record.id!==sessionId||!record.active||record.paused||record.listingEnabled===false||(previous&&previous.sourceTabId!==record.sourceTabId))stop();
    };
    browser.storage.onChanged.addListener(changed);window.addEventListener('scroll',schedule,{passive:true});
    interval=setInterval(schedule,2500);
    stop=()=>{if(stopped)return;stopped=true;clearTimeout(timer);clearInterval(interval);observer.disconnect();browser.storage.onChanged.removeListener(changed);window.removeEventListener('scroll',schedule);};
    void scan();
  }};
}

export interface UaeFetchResult{product?:UaeProduct;status?:number;error?:string;blocked?:boolean}
export async function fetchUaeProduct(value:string,market:UaeMarketId):Promise<UaeFetchResult>{
  const expected=uaeProductKey(value,market);if(!expected||location.protocol!=='https:'||!uaeListingMarket(location.href)&&uaeProductKey(location.href,market)===null)return {error:'INVALID_PRODUCT_URL'};
  const pageMarket=uaeListingMarket(location.href)??(uaeProductKey(location.href,market)?market:null);
  if(pageMarket!==market||new URL(expected).origin!==location.origin)return {error:'ORIGIN_MISMATCH'};
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
  try{
    const response=await fetch(expected,{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'follow',signal:controller.signal});
    if(response.status===403||response.status===429)return {status:response.status,error:'SITE_BLOCKED',blocked:true};
    if(response.status===503)return {status:response.status,error:'SITE_UNAVAILABLE',blocked:true};
    if(!response.ok)return {status:response.status,error:'HTTP_'+response.status};
    const finalUrl=new URL(response.url);
    if(market==='yandexmarket'&&/^\/(?:showcaptcha|checkcaptcha)(?:\/|$)/.test(finalUrl.pathname))return {status:response.status,error:'SECURITY_CHECK',blocked:true};
    // A rewritten slug is safe only when the exact opaque card ID survives.
    const sameCard=market==='yandexmarket'&&!!yandexCardId(expected)&&yandexCardId(finalUrl)===yandexCardId(expected);
    if(finalUrl.origin!==location.origin||(!sameCard&&uaeProductKey(finalUrl,market)!==expected))return {status:response.status,error:'REDIRECT_MISMATCH'};
    if(!(response.headers.get('content-type')??'').toLowerCase().includes('text/html'))return {status:response.status,error:'NOT_HTML'};
    const maxBytes=5*1024*1024;if(Number(response.headers.get('content-length'))>maxBytes)return {status:response.status,error:'DOCUMENT_TOO_LARGE'};
    const html=await response.text();if(html.length>maxBytes)return {status:response.status,error:'DOCUMENT_TOO_LARGE'};
    const doc=new DOMParser().parseFromString(html,'text/html');
    if(/just a moment|checking your browser|security verification|verify you are human|captcha|проверка безопасности/i.test(`${doc.title} ${(doc.body?.innerText??'').slice(0,1000)}`))return {status:response.status,error:'SECURITY_CHECK',blocked:true};
    const capture=readUaePage(doc,sameCard?expected:finalUrl),product=capture?.products.find(x=>x.source==='product'&&uaeProductKey(x.url,market)===expected);
    if(!product)return {status:response.status,error:market==='yandexmarket'?yandexDetailError(doc,finalUrl):'DETAILS_MISSING'};
    if(market==='yandexmarket'&&(!product.marketSku||!product.sellerId))return {status:response.status,error:'YANDEX_OFFER_IDENTITY_MISSING'};
    return {product,status:response.status};
  }catch(e){return {error:(e as Error).name==='AbortError'?'TIMEOUT':'NETWORK_ERROR'};}
  finally{clearTimeout(timeout);}
}
