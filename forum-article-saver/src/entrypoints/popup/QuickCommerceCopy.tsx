import {useEffect,useRef,useState} from 'preact/hooks';
import {browser} from 'wxt/browser';
import {readQuickCommerceTab} from '../../core/pipeline';
import {copyTextToClipboard} from '../../core/clipboard';
import type {QuickCommerceKind} from '../../core/quick-commerce';
import type {MarketId} from '../../core/marketplaces';
import type {Lang} from '../../core/types';
import {IconCopy} from '../../ui/icons';

export function QuickCommerceCopy({market,kind,tabId,lang}:{market:MarketId;kind:QuickCommerceKind;tabId:number;lang:Lang}){
  const ru=lang==='ru',l=(r:string,e:string)=>ru?r:e;
  const [busy,setBusy]=useState(false),[note,setNote]=useState(''),[prepared,setPrepared]=useState<{text:string;url:string;count:number}|null>(null);
  const live=useRef(true),running=useRef(false);
  useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  const copy=async()=>{
    if(running.current)return;running.current=true;setBusy(true);setNote('');
    try{
      const before=(await browser.tabs.get(tabId)).url;
      if(!before)throw Error('PAGE_CHANGED');
      const prior=prepared?.url===before?prepared:null;
      setPrepared(null);
      const result=prior??await readQuickCommerceTab(tabId,kind,lang);
      if(!result||('market' in result&&(result.market!==market||result.kind!==kind)))throw Error('PAGE_CHANGED');
      if(!result.count||!result.text)throw Error('EMPTY');
      if((await browser.tabs.get(tabId)).url!==before||!live.current)throw Error('PAGE_CHANGED');
      try{
        await copyTextToClipboard(result.text);
        if(live.current)setNote(kind==='product'?l('Карточка скопирована','Product copied'):l('Скопировано товаров: ','Products copied: ')+result.count);
      }catch{
        if(live.current){setPrepared({text:result.text,url:before,count:result.count});setNote(l('Нажмите ещё раз для копирования.','Tap again to copy.'));}
      }
    }catch(error){
      if(live.current)setNote((error as Error).message==='EMPTY'?l('Товары не найдены. Дождитесь загрузки и повторите.','No products found. Wait for the page to load and retry.'):l('Не удалось прочитать текущую страницу. Повторите.','Could not read the current page. Retry.'));
    }finally{running.current=false;if(live.current)setBusy(false);}
  };
  return <div class="quick-commerce">
    <button type="button" class="btn quick-commerce-copy" disabled={busy} onClick={()=>void copy()}>
      <IconCopy/>{busy?l('Чтение…','Reading…'):prepared?l('Копировать готовый текст','Copy prepared text'):kind==='product'?l('Быстро копировать карточку','Quick copy product'):l('Копировать текущую выдачу','Copy current listing')}
    </button>
    {note&&<p role="status" class="small">{note}</p>}
  </div>;
}
