import {useEffect,useMemo,useRef,useState} from 'preact/hooks';
import {lazy,Suspense} from 'preact/compat';
import { browser } from 'wxt/browser';
import { useConfirmDialog } from '../../ui/ConfirmDialog';
import type { Msg,WorkOverview } from '../../core/messages';
import { authorizeRuntimeMessage, parseRuntimeMessage } from '../../core/runtime-rpc';
import { canCancelExportPhase } from '../../core/export-lifecycle';
import { sendOzonControl } from '../../core/ozon-background';
import {UAE_MARKETS} from '../../core/retail-routes';
import {needsWorkPolling,selectWorkOverview,type WorkMarket as Market} from '../../ui/work-overview';
import {AsyncState} from '../../ui/AsyncState';
const CollectionExportPanel=lazy(()=>import('../../ui/CollectionExportPanel').then(m=>({default:m.CollectionExportPanel})));
export function ActiveWorkPanel({ru,currentMarket,view='export'}:{ru:boolean;view?:string;currentMarket?:string|null}) {
  const ask=useConfirmDialog();
  const [work,setWork]=useState<WorkOverview|null>(null);
  const [busy,setBusy]=useState(false),[note,setNote]=useState(''),[showArchived,setShowArchived]=useState(view==='collections');
  const l=(r:string,e:string)=>ru?r:e;
  const [loadError,setLoadError]=useState(false);
  const serial=useRef(0),mounted=useRef(false),inFlight=useRef(false),retryNow=useRef<()=>void>(()=>{});
  const refresh=async()=>{
    const ticket=++serial.current;
    try{
      const next=await browser.runtime.sendMessage({type:'fas/work'} satisfies Msg) as WorkOverview|undefined;
      if(!next||!Array.isArray(next.marketplace)||!Array.isArray(next.tabs)||!next.sessions)throw Error('WORK_UNAVAILABLE');
      if(mounted.current&&ticket===serial.current){setWork(next);setLoadError(false);}
      return next;
    }catch(error){
      if(mounted.current&&ticket===serial.current)setLoadError(true);
      throw error;
    }
  };
  useEffect(()=>{
    mounted.current=true;
    let alive=true, loading=false, dirty=false, retry=false, timer:ReturnType<typeof setTimeout>;
    const schedule=(delay=180)=>{
      if(!alive || document.hidden)return;
      if(loading){dirty=true;return;}
      clearTimeout(timer);
      timer=setTimeout(()=>void poll(),delay);
    };
    const poll=async()=>{
      if(!alive || document.hidden)return;
      dirty=false; loading=true;
      let delay:number|undefined;
      try{
        const next=await refresh();
        retry=false;
        if(needsWorkPolling(next))delay=1000;
      }catch{
        if(!retry){retry=true;delay=3000;}
      }finally{
        loading=false;
        if(dirty)schedule();
        else if(delay!==undefined)schedule(delay);
      }
    };
    const wake=()=>{
      if(document.hidden){clearTimeout(timer);return;}
      retry=false;
      schedule();
    };
    retryNow.current=()=>{retry=false;schedule(0);};
    const changed=(changes:Record<string,unknown>)=>{
      if(Object.keys(changes).some(key=>/session|phase|record|work|listing|ozonStateV4/i.test(key)))wake();
    };
    const message=(raw:unknown,sender:{url?:string;frameId?:number;tab?:{id?:number};incognito?:boolean})=>{ const m=parseRuntimeMessage('background',raw);if(m&&m.type==='fas/phase'&&authorizeRuntimeMessage('background',m,sender,browser.runtime.getURL('/'),browser.runtime.id))wake(); };
    document.addEventListener('visibilitychange',wake);
    browser.storage.onChanged.addListener(changed);
    browser.runtime.onMessage.addListener(message);
    void poll();
    return()=>{
      alive=false;mounted.current=false;++serial.current;retryNow.current=()=>{};clearTimeout(timer);
      document.removeEventListener('visibilitychange',wake);
      browser.storage.onChanged.removeListener(changed);
      browser.runtime.onMessage.removeListener(message);
    };
  },[]);
  const command=async(task:()=>Promise<void>)=>{
    if(inFlight.current||loadError)return;
    inFlight.current=true;setBusy(true);setNote('');
    try{await task();await refresh();}
    catch(e){if(mounted.current)setNote(String((e as Error).message??e));}
    finally{inFlight.current=false;if(mounted.current)setBusy(false);}
  };
  const marketCommand=async(market:Market,action:'stop'|'clear'|'pause'|'resume')=>{
    const fast=work?.sessions?.[market.key]?.mode==='listing_only';
    const sessionId=work?.fullCollections?.[market.key]?.id;
    const msg=fast?{type:'fas/fast-'+action,market:market.key}:Object.hasOwn(UAE_MARKETS,market.key)?{type:'fas/uae-'+action,market:market.key,sessionId}:{type:'fas/'+market.key+'-'+action,sessionId};
    // No tab ID: stopping from another site must not capture a new card.
    const r=market.key==='ozon'&&!fast?await sendOzonControl({sendMessage:m=>browser.runtime.sendMessage(m)},msg):
      await browser.runtime.sendMessage(msg) as {error?:string;session?:unknown}|undefined;
    if(!r||r.error)throw Error(r?.error??l('Фоновый обработчик недоступен','Background unavailable'));
  };
  const model=useMemo(()=>work?selectWorkOverview(work,view,currentMarket):null,[work,view,currentMarket]);
  const retry=()=>retryNow.current();
  const unavailable=<AsyncState kind="error" action={retry} actionLabel={l('Повторить','Retry')}>{l('Не удалось обновить задачи.','Could not refresh tasks.')}</AsyncState>;
  if(!work||!model)return view==='export'?null:loadError?unavailable:<AsyncState kind="loading">{l('Загрузка задач…','Loading tasks…')}</AsyncState>;
  const {tabs,active,archived,visible,running,paused,saved}=model;
  const disabled=busy||loadError;
  const fastCollections=view==='collections'?work.fastCollections:undefined;
  const fullCollections=view==='collections'?work.fullCollections:undefined;
  const hasCollections=Object.values(fastCollections??{}).some(s=>s&&s.count>0)||Object.values(fullCollections??{}).some(s=>s&&s.products+s.sellers>0);
  const finished=tabs.some(({phase})=>phase.kind==='done'||phase.kind==='failed'||phase.kind==='cancelled');
  if(!visible.length&&!archived.length&&active.length<=1&&!tabs.length&&!note&&!hasCollections)return loadError?view==='export'?null:unavailable:view==='export'?null:<AsyncState kind="empty">{view==='tasks'?l('Нет задач','No tasks'):l('Нет записей','No recordings')}</AsyncState>;
  return <section class={`active-work${view==='overview'?' active-work-overview':''}`} aria-label={l('Активные задачи','Active tasks')}>
    <div class="work-top"><strong class="small">{l('Задачи и записи','Tasks & recordings')}{active.length?' · '+active.length:''}</strong>{archived.length>0&&<button class="link small" aria-expanded={showArchived} onClick={()=>setShowArchived(v=>!v)}>{showArchived?l('Скрыть завершённые','Hide saved'):l('Завершённые','Saved')+' ('+archived.length+')'}</button>}</div>
    {view!=='export'&&<div class="work-summary" aria-label={l('Сводка','Overview')}>
      <span>{l('В работе','Running')} <b>{running}</b></span>
      <span>{l('На паузе','Paused')} <b>{paused}</b></span>
      {view!=='tasks'&&<span>{l('Сохранено','Saved')} <b>{saved}</b></span>}
    </div>}
    {loadError&&unavailable}
    {hasCollections&&<Suspense fallback={<AsyncState kind="loading">{l('Загрузка коллекций…','Loading collections…')}</AsyncState>}><CollectionExportPanel fast={fastCollections??{}} full={fullCollections??{}} ru={ru} disabled={disabled}/></Suspense>}
    {active.length>1&&<button class="btn stop-export-btn" disabled={disabled} onClick={()=>void command(async()=>{
      const results=await Promise.allSettled(active.map(({market})=>marketCommand(market,'stop')));
      const failures=results.flatMap((r,i)=>r.status==='rejected'?[active[i]!.market.site+': '+String(r.reason)]:[]);
      if(failures.length)throw Error(failures.join('; '));
    })}>{l('Остановить все записи','Stop all recordings')}</button>}
    {[...visible,...(showArchived?archived:[])].map(({market,session,items})=><div key={market.key} class="small work-row">
      {view==='overview'&&<svg class="overview-task-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3.5h2v2H2zM6 4.5h8M2 9h2v2H2zM6 10h8"/></svg>}
      <div class="work-top"><span><b>{market.site}</b>{session?.mode==='listing_only'?' · '+l('только выдача','listing only'):''}{session?' · '+l('собрано ','saved ')+session.count:''}
      {session&&<span class={session.paused?'warn':session.active&&session.error?'err':'muted'}> · {
        !session.active?l('остановлено','stopped'):session.paused?l('пауза','paused'):session.error?l('ошибка','error'):
        items.length||session.pending?l('сбор','collecting'):l('ожидание карточек','waiting for cards')}</span>}</span>
      {session&&<div class="work-controls">{session.active?<>
        <button class="btn sm" aria-label={(session.paused?l('Продолжить ','Resume '):l('Пауза ','Pause '))+market.site} disabled={disabled} onClick={()=>void command(()=>marketCommand(market,session.paused?'resume':'pause'))}>{session.paused?l('Продолжить','Resume'):l('Пауза','Pause')}</button>
        <button class="btn sm stop-export-btn" aria-label={l('Остановить ','Stop ')+market.site} disabled={disabled} onClick={()=>void command(()=>marketCommand(market,'stop'))}>{l('Стоп','Stop')}</button>
      </>:<button class="link" aria-label={l('Очистить ','Clear ')+market.site} disabled={disabled} onClick={()=>ask(l('Удалить запись '+market.site+'?','Delete '+market.site+' recording?'),()=>void command(()=>marketCommand(market,'clear')))}>{l('Очистить','Clear')}</button>}</div>}</div>
      {session&&(session.pending>0||session.failed>0)&&<div class="muted work-item">{l('В очереди: ','Pending: ')}{session.pending} · {l('Ошибки: ','Errors: ')}{session.failed}</div>}
      {items.length>0&&<details class="work-details"><summary>{l('В работе','In progress')}: {items.length}</summary>{items.slice(0,3).map(w=><div class="muted work-item" key={w.id}>
        {w.kind==='product'?l('Товар','Product'):w.kind==='store'?l('Магазин','Store'):l('Выдача','Listing')}
        {w.item?' #'+w.item:''}{w.title?' · '+w.title:''}{w.position?' · '+l('позиция ','result ')+w.position:''}
        {' · '}<button class="link" onClick={()=>void browser.tabs.update(w.tabId,{active:true}).catch(()=>{})}>{l('вкладка','tab')} {w.tabId}</button>
      </div>)}
      {items.length>3&&<div class="muted">{l('И ещё ','And ')}{items.length-3}{l(' задач',' more')}</div>}
      </details>}

    </div>)}
    {[...tabs.filter(x=>['run','paused','ready'].includes(x.phase.kind)),...tabs.filter(x=>!['run','paused','ready'].includes(x.phase.kind)).sort((a,b)=>(b.phase.updatedAt??0)-(a.phase.updatedAt??0)).slice(0,4)].map(({tabId,phase})=><div class={`small${view==='overview'?' overview-tab-row':''}`} key={tabId}>
      {view==='overview'&&<svg class="overview-task-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3.5h2v2H2zM6 4.5h8M2 9h2v2H2zM6 10h8"/></svg>}
      <b>{phase.site??l('Экспорт','Export')}</b>{' · '}
      <button class="link" onClick={()=>void browser.tabs.update(tabId,{active:true}).catch(()=>{})}>{l('вкладка','tab')} {tabId}</button>
      <div class={phase.kind==='failed'?'err work-item':phase.kind==='paused'?'warn work-item':'muted work-item'}>{
        phase.kind==='run'?[phase.total?String(phase.done??0)+'/'+phase.total:l('Выполняется','Running'),phase.current,phase.failed?l('Ошибки: ','Errors: ')+phase.failed:null].filter(Boolean).join(' · ')
        :phase.kind==='paused'?[l('Пауза','Paused'),phase.total?phase.done+'/'+phase.total:null,phase.text].filter(Boolean).join(' · '):phase.kind==='ready'?l('Файл готов','File ready'):phase.kind==='done'?
          phase.warning?l('Готово с предупреждениями','Done with warnings'):l('Готово','Done'):phase.kind==='cancelled'?l('Остановлено','Stopped'):phase.text}</div>
      {canCancelExportPhase(phase)&&<button class="btn sm stop-export-btn" disabled={disabled} onClick={()=>void command(async()=>{
        const r=await browser.runtime.sendMessage({type:'fas/work-cancel',tabId,runId:phase.runId!} satisfies Msg) as {ok?:boolean}|undefined;
        if(!r?.ok)throw Error(l('Не удалось остановить задачу. Проверьте исходную вкладку.','Unable to stop task. Check source tab.'));
      })}>{l('Остановить экспорт','Stop export')}</button>}
    </div>)}
    {finished&&<button class="link" disabled={disabled} onClick={()=>void command(async()=>{
      const r=await browser.runtime.sendMessage({type:'fas/work-clear'} satisfies Msg);
      if(!r)throw Error(l('Не удалось очистить задачи','Could not clear tasks'));
    })}>{l('Очистить завершённые задачи','Clear finished tasks')}</button>}
    {note&&<p class="err small" role="status">{note}</p>}
  </section>;
}
