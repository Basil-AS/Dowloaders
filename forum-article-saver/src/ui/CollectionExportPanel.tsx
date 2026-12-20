import {useEffect,useMemo,useRef,useState} from 'preact/hooks';
import {browser} from 'wxt/browser';
import {marketplaces,type MarketId} from '../core/marketplaces';
import type {FastCollections,FullCollections} from '../core/messages';
import {prepareFastRecording} from '../core/fast-recording-export';
import {prepareFullRecording} from '../core/full-recording-export';
import {collectionExportErrorLabel,verifiedExportCountLabel} from './collection-export-status';
import {androidRuntime} from '../core/platform-runtime';
import {deliverExport,deliveryLabel} from '../core/export-delivery';
import type {JsonExportCountManifest} from '../core/json-collection';

type ExportRow={market:MarketId;mode:'full'|'listing_only';id:string;count:number;sellers:number;active:boolean;paused:boolean;pending:number;failed:number};
export function CollectionExportPanel({fast,full,ru,disabled}:{fast:FastCollections;full:FullCollections;ru:boolean;disabled:boolean}){
  const l=(r:string,e:string)=>ru?r:e;
  const rows=useMemo(()=>{
    const result:ExportRow[]=[];
    for(const market of Object.keys(marketplaces) as MarketId[]){
      const f=full[market],q=fast[market];
      if(f&&f.products+f.sellers>0)result.push({market,mode:'full',id:f.id,count:f.products,sellers:f.sellers,active:f.active,paused:f.paused,pending:f.pending,failed:f.failed});
      if(q&&q.count>0)result.push({market,mode:'listing_only',id:q.id,count:q.count,sellers:0,active:q.active,paused:q.paused,pending:0,failed:0});
    }
    return result.sort((a,b)=>marketplaces[a.market].label.localeCompare(marketplaces[b.market].label)||a.mode.localeCompare(b.mode));
  },[fast,full]);
  const key=(row:ExportRow)=>(row.mode==='full'?'full:':'fast:')+row.market;
  const [selected,setSelected]=useState('');
  const row=rows.find(r=>key(r)===selected)??rows[0];
  const selection=row?key(row)+':'+row.id:'';
  const latest=useRef(selection);latest.current=selection;
  const [busy,setBusy]=useState(false),[note,setNote]=useState(''),[inbox,setInbox]=useState(false);
  const [prepared,setPrepared]=useState<{url:string;name:string;selection:string;format:'json'|'md'|'toon'}|null>(null);
  const alive=useRef(false),inFlight=useRef(false),objectUrl=useRef('');
  const clear=()=>{if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);objectUrl.current='';setPrepared(null);setInbox(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);};},[]);
  useEffect(()=>{clear();setNote('');},[selection]);
  const prepare=async(format:'json'|'md'|'toon')=>{
    if(!row||disabled||inFlight.current)return;
    const target=selection;
    inFlight.current=true;setBusy(true);clear();setNote(l('Подготовка файла…','Preparing file…'));
    const current=()=>alive.current&&latest.current===target;
    try{
      const result=row.mode==='full'?await prepareFullRecording(row.market,row.id,format,ru):await prepareFastRecording(row.market,row.id,format,ru);
      const {data,name}=result;
      const countFeedback=(format==='json'||format==='toon')&&'countManifest' in result&&result.countManifest
        ?verifiedExportCountLabel(result.countManifest as JsonExportCountManifest,ru):null;
      const mobile=await androidRuntime();
      if(!current())return;
      if(mobile){
        const result=await deliverExport(data,name,format,true);
        if(current()){setNote([deliveryLabel(result,ru),countFeedback].filter(Boolean).join(' '));setInbox(!!result.inboxId);}
      }else{
        const blob=data instanceof Blob?data:new Blob([data],{type:format==='toon'?'text/toon;charset=utf-8':format==='json'?'application/json':'text/markdown;charset=utf-8'});
        const url=URL.createObjectURL(blob);objectUrl.current=url;
        setPrepared({url,name,selection:target,format});setNote([l('Снимок готов','Snapshot ready'),countFeedback].filter(Boolean).join(' '));
      }
    }catch(error){
      if(current())setNote(collectionExportErrorLabel(error,ru));
    }finally{inFlight.current=false;if(alive.current)setBusy(false);}
  };
  if(!row)return null;
  return <div class="collection-exports">
    <strong class="small">{l('Экспорт коллекций','Export collections')}</strong>
    <div class="collection-export-controls">
      <select class="field" aria-label={l('Коллекция','Collection')} value={key(row)} disabled={busy||disabled} onChange={event=>setSelected(event.currentTarget.value)}>
        {rows.map(r=><option key={key(r)} value={key(r)}>{marketplaces[r.market].label} · {r.mode==='full'?l('полная','full'):l('быстрая','fast')} · {r.count} {l('тов.','products')}{r.sellers?' + '+r.sellers+' '+l('прод.','sellers'):''} · {r.active?(r.paused?l('пауза','paused'):l('сбор','collecting')):l('сохранена','saved')}</option>)}
      </select>
      <button type="button" class="btn sm" disabled={busy||disabled} onClick={()=>void prepare('json')}>{l('Подготовить JSON','Prepare JSON')}</button>
      <button type="button" class="btn sm" disabled={busy||disabled} onClick={()=>void prepare('toon')}>{l('Подготовить TOON','Prepare TOON')}</button>
      <button type="button" class="btn sm" disabled={busy||disabled} onClick={()=>void prepare('md')}>{l('Подготовить MD','Prepare MD')}</button>
    </div>
    {(row.pending>0||row.failed>0||row.active)&&<p class="muted small">{l('Снимок текущих данных; ожидают: ','Current snapshot; pending: ')}{row.pending} · {l('ошибок: ','failed: ')}{row.failed}</p>}
    {prepared&&prepared.selection===selection&&<a class="btn primary" href={prepared.url} download={prepared.name}>{l('Сохранить','Save')} {prepared.format.toUpperCase()}</a>}
    {inbox&&<a class="link" href={browser.runtime.getURL('/files.html')}>{l('Готовые файлы','Prepared files')}</a>}
    {note&&<p role="status" class="muted small">{note}</p>}
  </div>;
}
