import { useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { nextMobileCandidate,type Market,type MobileCandidate,type QueueMode } from '../../core/mobile-queue';
import { ozonSku } from '../../core/ozon';
import { aliKind } from '../../core/aliexpress';
import { wbKind } from '../../core/wildberries';
export function MobileQueue({market,mode,changeMode,tasks,tabId,current,paused,ru,busy}:{market:Market;mode:QueueMode;changeMode:(mode:QueueMode)=>void;tasks:MobileCandidate[];tabId?:number|null;current?:string;paused?:boolean;ru:boolean;busy:boolean}){
  const [error,setError]=useState(''),[opening,setOpening]=useState(false);
  const l=(r:string,e:string)=>ru?r:e;
  const next=nextMobileCandidate(market,tasks,current);
  const count=tasks.filter(t=>!t.state||t.state==='pending').length;
  async function open(){
    if(!next||opening||paused)return;
    setOpening(true);setError('');
    try{
      const tab=tabId==null?null:await browser.tabs.get(tabId).catch(()=>null);
      // Never replace a listing or another site. Only replace a known product
      // when the user explicitly requests the next item in that detail tab.
      const here=tab?.url;
      const detail=here&&current===here&&(market==='Ozon'?!!ozonSku(here):market==='AliExpress'?aliKind(here)==='product'||aliKind(here)==='store':wbKind(here)==='product'||wbKind(here)==='store');
      if(detail&&tab?.id!=null)await browser.tabs.update(tab.id,{url:next.url,active:true});
      else await browser.tabs.create({url:next.url,active:true});
    }catch{setError(l('Не удалось открыть карточку','Could not open item'));}
    finally{setOpening(false);}
  }
  return <section class="mobile-queue">
    <div class="row"><label>{l('Режим сбора','Collection mode')}</label><select class="field" disabled={busy} value={mode} onChange={e=>changeMode(e.currentTarget.value==='auto'?'auto':'guided')}>
      <option value="guided">{l('В открытых вкладках','Open tabs')}</option><option value="auto">{l('Автоматический (бета)','Automatic (beta)')}</option>
    </select></div>
    {mode==='guided'&&<><p class="muted small">{l('Прокрутите каталог для поиска товаров. Открывайте карточки из очереди — данные сохраняются при загрузке страницы.','Scroll the catalog to discover items. Open queued cards; loaded details are saved.')}</p>
      <p class="small">{l('В очереди: ','Queued: ')}<b>{count}</b>{next?.title?' · '+next.title:''}</p>
      <button class="btn primary" disabled={!next||paused||busy||opening} onClick={()=>void open()}>{l('Открыть следующую карточку','Open next item')}</button>
      {paused&&<p class="muted small">{l('Сначала возобновите сбор.','Resume recording first.')}</p>}</>}
    {error&&<p role="status" class="warn small">{error}</p>}
  </section>;
}
