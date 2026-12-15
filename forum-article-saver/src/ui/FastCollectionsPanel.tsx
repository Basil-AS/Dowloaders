import {useEffect,useMemo,useRef,useState} from 'preact/hooks';
import {browser} from 'wxt/browser';
import {marketplaces,type MarketId} from '../core/marketplaces';
import type {FastCollections} from '../core/messages';
import {prepareFastRecording} from '../core/fast-recording-export';
import {androidRuntime} from '../core/platform-runtime';
import {deliverExport,deliveryLabel} from '../core/export-delivery';

export function FastCollectionsPanel({collections,ru,disabled}:{collections:FastCollections;ru:boolean;disabled:boolean}){
  const l=(r:string,e:string)=>ru?r:e;
  const rows=useMemo(()=>Object.entries(collections).flatMap(([key,value])=>
    value&&value.count>0&&Object.hasOwn(marketplaces,key)?[{market:key as MarketId,value}]:[]
  ).sort((a,b)=>marketplaces[a.market].label.localeCompare(marketplaces[b.market].label)),[collections]);
  const [selected,setSelected]=useState<MarketId|''>('');
  const row=rows.find(r=>r.market===selected)??rows[0];
  const selection=row?row.market+':'+row.value.id:'';
  const latest=useRef(selection);latest.current=selection;
  const [busy,setBusy]=useState(false),[note,setNote]=useState(''),[inbox,setInbox]=useState(false);
  const [prepared,setPrepared]=useState<{url:string;name:string;selection:string;format:'json'|'md'}|null>(null);
  const alive=useRef(false),inFlight=useRef(false),objectUrl=useRef('');
  const clear=()=>{if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);objectUrl.current='';setPrepared(null);setInbox(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);};},[]);
  useEffect(()=>{clear();setNote('');},[selection]);
  const prepare=async(format:'json'|'md')=>{
    if(!row||disabled||inFlight.current)return;
    const target=selection;
    inFlight.current=true;setBusy(true);clear();setNote(l('Подготовка файла…','Preparing file…'));
    const current=()=>alive.current&&latest.current===target;
    try{
      const {data,name}=await prepareFastRecording(row.market,row.value.id,format,ru);
      const mobile=await androidRuntime();
      if(!current())return;
      if(mobile){
        const result=await deliverExport(data,name,format,true);
        if(current()){setNote(deliveryLabel(result,ru));setInbox(!!result.inboxId);}
      }else{
        const url=URL.createObjectURL(data);objectUrl.current=url;
        setPrepared({url,name,selection:target,format});setNote(l('Снимок готов','Snapshot ready'));
      }
    }catch(error){
      if(current()){
        const code=error instanceof Error?error.message:'';
        setNote(code==='RECORDING_STORAGE_EXPORT_CHANGED'?l('Запись изменилась. Приостановите сбор и повторите.','Recording changed. Pause capture and retry.'):
          code==='EMPTY_RECORDING'?l('В записи нет товаров.','No products in this recording.'):
          l('Не удалось подготовить файл. Повторите.','Could not prepare file. Retry.'));
      }
    }finally{inFlight.current=false;if(alive.current)setBusy(false);}
  };
  if(!row)return null;
  return <div class="fast-collections">
    <strong class="small">{l('Экспорт быстрых коллекций','Export fast collections')}</strong>
    <div class="collection-export-controls">
      <select class="field" aria-label={l('Быстрая коллекция','Fast collection')} value={row.market} disabled={busy||disabled} onChange={event=>setSelected(event.currentTarget.value as MarketId)}>
        {rows.map(({market,value})=><option key={market} value={market}>{marketplaces[market].label} · {value.count} · {value.active?(value.paused?l('пауза','paused'):l('сбор','collecting')):l('сохранена','saved')}</option>)}
      </select>
      <button type="button" class="btn sm" disabled={busy||disabled} onClick={()=>void prepare('json')}>{l('Подготовить JSON','Prepare JSON')}</button>
      <button type="button" class="btn sm" disabled={busy||disabled} onClick={()=>void prepare('md')}>{l('Подготовить MD','Prepare MD')}</button>
    </div>
    {prepared&&prepared.selection===selection&&<a class="btn primary" href={prepared.url} download={prepared.name}>{l('Сохранить','Save')} {prepared.format.toUpperCase()}</a>}
    {inbox&&<a class="link" href={browser.runtime.getURL('/files.html')}>{l('Готовые файлы','Prepared files')}</a>}
    {note&&<p role="status" class="muted small">{note}</p>}
  </div>;
}
