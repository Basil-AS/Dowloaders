import { useState,useEffect,useRef } from 'preact/hooks';
import { browser } from 'wxt/browser';
import {watchTarget,watchOrigins,type Product} from '../core/price-watch';
import {watchRepository,WATCH_CHANGE_KEY} from '../core/watch-storage';
import { readWatchProductTab } from '../core/pipeline';
import { hasWatchPrice,watchProductMatches } from '../core/price-watch-reader';
export function WatchButton({product,ru,tabId,onRead}:{product:Product;ru:boolean;tabId?:number|null;onRead?:(p:Product)=>void}){
  const target=watchTarget(product.url),l=(r:string,e:string)=>ru?r:e;
  const [added,setAdded]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(false),[busy,setBusy]=useState(false);
  const inFlight=useRef(false);
  useEffect(()=>{
    if(!target)return;
    let active=true,revision=0;
    setAdded(false);setSaved(false);setError('');
    const refresh=()=>{
      const current=++revision;
      void watchRepository.metadata(target.id).then(value=>{if(active&&current===revision)setAdded(!!value);},()=>{if(active&&current===revision)setError(l('Хранилище недоступно','Storage unavailable'));});
    };
    const changed=(changes:Record<string,{newValue?:unknown}>)=>{
      const value=changes[WATCH_CHANGE_KEY]?.newValue as {id?:string|null}|undefined;
      if(value&&(value.id===null||value.id===target.id))refresh();
    };
    refresh();browser.storage.local.onChanged.addListener(changed);
    return()=>{active=false;browser.storage.local.onChanged.removeListener(changed);};
  },[target?.id]);
  if(!target)return null;
  async function save(action:'add'|'snapshot'){
    if(inFlight.current)return;
    inFlight.current=true;setBusy(true);setError('');setSaved(false);
    try{
      if(!await browser.permissions.request({origins:watchOrigins(target!.url)}))throw Error(l('Разрешите доступ к площадке','Allow marketplace access'));
      if(tabId==null)throw Error(l('Откройте карточку товара','Open the product page'));
      const tab=await browser.tabs.get(tabId);
      if(tab.incognito)throw Error(l('Мониторинг недоступен в приватной вкладке','Price watch is unavailable in private tabs'));
      // Always read the current document instead of saving the previous
      // popup snapshot after SPA navigation or a change of SKU/price.
      const r=await readWatchProductTab(tabId,target!.url);
      if(!r.product||!watchProductMatches(target!.url,r.product)||!hasWatchPrice(r.product)){
        throw Error(l('Не удалось подтвердить цену выбранной карточки. Обновите данные.','Could not verify the selected card price. Refresh the page data.')+(r.error?' · '+r.error:''));
      }
      const result=await browser.runtime.sendMessage({type:'price-watch',action,product:r.product});
      if(!result?.ok)throw Error(result?.error||'Storage error');
      onRead?.(r.product);setAdded(true);setSaved(action==='snapshot');
    }catch(e){setError((e as Error).message??String(e));}
    finally{inFlight.current=false;setBusy(false);}
  }
  return <div class="watch-buttons">
    <div class="actions">
      <button class="btn sm" disabled={busy} onClick={()=>added
        ?void browser.tabs.create({url:browser.runtime.getURL('/options.html')+'#monitor'}).catch(()=>setError(l('Не удалось открыть мониторинг','Could not open price watch')))
        :void save('add')}>{busy?l('Чтение цены…','Reading price…'):added?l('Открыть мониторинг','Open price watch'):l('Следить за ценой','Track price')}</button>
      {added&&<button class="btn sm" disabled={busy} onClick={()=>void save('snapshot')}>{l('Сохранить цену из вкладки','Save displayed price')}</button>}
    </div>
    {saved&&<p class="muted small" role="status">{l('Замер сохранён','Observation saved')}</p>}
    {error&&<p class="warn small" role="alert">{error}</p>}
  </div>;
}
