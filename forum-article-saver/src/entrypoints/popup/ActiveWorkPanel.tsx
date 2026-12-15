import { useEffect,useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { useConfirmDialog } from '../../ui/ConfirmDialog';
import type { Msg,WorkOverview } from '../../core/messages';
import { sendOzonControl } from '../../core/ozon-background';
import {UAE_MARKETS,type UaeMarketId} from '../../core/uae-marketplaces';

type Market={site:string;key:'ozon'|'ali'|'wb'|UaeMarketId};
const markets:Market[]=[{site:'Ozon',key:'ozon'},{site:'AliExpress',key:'ali'},{site:'Wildberries',key:'wb'},...(Object.keys(UAE_MARKETS) as UaeMarketId[]).map(key=>({key,site:UAE_MARKETS[key].label}))];
export function ActiveWorkPanel({ru,currentMarket,view='export'}:{ru:boolean;view?:string;currentMarket?:string|null}) {
  const ask=useConfirmDialog();
  const [work,setWork]=useState<WorkOverview|null>(null);
  const [busy,setBusy]=useState(false),[note,setNote]=useState(''),[showArchived,setShowArchived]=useState(view==='collections');
  const l=(r:string,e:string)=>ru?r:e;
  const refresh=async()=>{
    const next=await browser.runtime.sendMessage({type:'fas/work'} satisfies Msg) as WorkOverview|undefined;
    setWork(next??null);
  };
  useEffect(()=>{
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
        const next=await browser.runtime.sendMessage({type:'fas/work'} satisfies Msg) as WorkOverview|undefined;
        retry=false;
        if(alive)setWork(next??null);
        if(next && (next.marketplace.length || Object.values(next.sessions??{}).some(s=>s?.active)
            || next.tabs.some(t=>t.phase.kind==='run')))delay=1000;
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
    const changed=(changes:Record<string,unknown>)=>{
      if(Object.keys(changes).some(key=>/session|phase|record|work|listing|ozonStateV4/i.test(key)))wake();
    };
    const message=(m:unknown)=>{ if((m as {type?:string})?.type==='fas/phase')wake(); };
    document.addEventListener('visibilitychange',wake);
    browser.storage.onChanged.addListener(changed);
    browser.runtime.onMessage.addListener(message);
    void poll();
    return()=>{
      alive=false;clearTimeout(timer);
      document.removeEventListener('visibilitychange',wake);
      browser.storage.onChanged.removeListener(changed);
      browser.runtime.onMessage.removeListener(message);
    };
  },[]);
  const command=async(task:()=>Promise<void>)=>{
    if(busy)return;
    setBusy(true);setNote('');
    try{await task();await refresh();}
    catch(e){setNote(String((e as Error).message??e));}
    finally{setBusy(false);}
  };
  const marketCommand=async(market:Market,action:'stop'|'clear'|'pause'|'resume')=>{
    const fast=work?.sessions?.[market.key]?.mode==='listing_only';
    const msg=fast?{type:'fas/fast-'+action,market:market.key}:Object.hasOwn(UAE_MARKETS,market.key)?{type:'fas/uae-'+action,market:market.key}:{type:'fas/'+market.key+'-'+action};
    // No tab ID: stopping from another site must not capture a new card.
    const r=market.key==='ozon'&&!fast?await sendOzonControl({sendMessage:m=>browser.runtime.sendMessage(m)},msg):
      await browser.runtime.sendMessage(msg) as {error?:string;session?:unknown}|undefined;
    if(!r||r.error)throw Error(r?.error??l('Фоновый обработчик недоступен','Background unavailable'));
  };
  if(!work)return null;
  const tabs=view==='collections'?[]:work.tabs;
  const marketRows=markets.flatMap(market=>{
    const session=work.sessions?.[market.key];
    const items=work.marketplace.filter(x=>x.site===market.site);
    return session||items.length?[{market,session,items}]:[];
  });
  const active=marketRows.filter(r=>r.session?.active);
  const archived=view==='tasks'?[]:marketRows.filter(r=>r.market.key!==currentMarket&&!r.session?.active&&!r.items.length);
  const visible=marketRows.filter(r=>r.market.key!==currentMarket&&(r.session?.active||r.items.length));

  const finished=tabs.some(({phase})=>phase.kind==='done'||phase.kind==='failed'||phase.kind==='cancelled');
  if(!visible.length&&!archived.length&&active.length<=1&&!tabs.length&&!note)return view==='export'?null:<p class="muted" role="status">{view==='tasks'?l('Нет задач','No tasks'):l('Нет записей','No recordings')}</p>;
  return <section class="active-work" aria-label={l('Активные задачи','Active tasks')}>
    <div class="work-top"><strong class="small">{l('Задачи и записи','Tasks & recordings')}{active.length?' · '+active.length:''}</strong>{archived.length>0&&<button class="link small" aria-expanded={showArchived} onClick={()=>setShowArchived(v=>!v)}>{showArchived?l('Скрыть завершённые','Hide saved'):l('Завершённые','Saved')+' ('+archived.length+')'}</button>}</div>
    {active.length>1&&<button class="btn" disabled={busy} onClick={()=>void command(async()=>{
      const results=await Promise.allSettled(active.map(({market})=>marketCommand(market,'stop')));
      const failures=results.flatMap((r,i)=>r.status==='rejected'?[active[i]!.market.site+': '+String(r.reason)]:[]);
      if(failures.length)throw Error(failures.join('; '));
    })}>{l('Остановить все записи','Stop all recordings')}</button>}
    {[...visible,...(showArchived?archived:[])].map(({market,session,items})=><div key={market.key} class="small work-row">
      <div class="work-top"><span><b>{market.site}</b>{session?.mode==='listing_only'?' · '+l('только выдача','listing only'):''}{session?' · '+l('собрано ','saved ')+session.count:''}
      {session&&<span class={session.paused?'warn':session.active&&session.error?'err':'muted'}> · {
        !session.active?l('остановлено','stopped'):session.paused?l('пауза','paused'):session.error?l('ошибка','error'):
        items.length||session.pending?l('сбор','collecting'):l('ожидание карточек','waiting for cards')}</span>}</span>
      {session&&<div class="work-controls">{session.active?<>
        <button class="btn sm" aria-label={(session.paused?l('Продолжить ','Resume '):l('Пауза ','Pause '))+market.site} disabled={busy} onClick={()=>void command(()=>marketCommand(market,session.paused?'resume':'pause'))}>{session.paused?l('Продолжить','Resume'):l('Пауза','Pause')}</button>
        <button class="btn sm" aria-label={l('Остановить ','Stop ')+market.site} disabled={busy} onClick={()=>void command(()=>marketCommand(market,'stop'))}>{l('Стоп','Stop')}</button>
      </>:<button class="link" aria-label={l('Очистить ','Clear ')+market.site} disabled={busy} onClick={()=>ask(l('Удалить запись '+market.site+'?','Delete '+market.site+' recording?'),()=>void command(()=>marketCommand(market,'clear')))}>{l('Очистить','Clear')}</button>}</div>}</div>
      {session&&(session.pending>0||session.failed>0)&&<div class="muted work-item">{l('В очереди: ','Pending: ')}{session.pending} · {l('Ошибки: ','Errors: ')}{session.failed}</div>}
      {items.length>0&&<details class="work-details"><summary>{l('В работе','In progress')}: {items.length}</summary>{items.slice(0,3).map(w=><div class="muted work-item" key={w.id}>
        {w.kind==='product'?l('Товар','Product'):w.kind==='store'?l('Магазин','Store'):l('Выдача','Listing')}
        {w.item?' #'+w.item:''}{w.title?' · '+w.title:''}{w.position?' · '+l('позиция ','result ')+w.position:''}
        {' · '}<button class="link" onClick={()=>void browser.tabs.update(w.tabId,{active:true}).catch(()=>{})}>{l('вкладка','tab')} {w.tabId}</button>
      </div>)}
      {items.length>3&&<div class="muted">{l('И ещё ','And ')}{items.length-3}{l(' задач',' more')}</div>}
      </details>}

    </div>)}
    {[...tabs.filter(x=>['run','paused','ready'].includes(x.phase.kind)),...tabs.filter(x=>!['run','paused','ready'].includes(x.phase.kind)).sort((a,b)=>(b.phase.updatedAt??0)-(a.phase.updatedAt??0)).slice(0,4)].map(({tabId,phase})=><div class="small" key={tabId}>
      <b>{phase.site??l('Экспорт','Export')}</b>{' · '}
      <button class="link" onClick={()=>void browser.tabs.update(tabId,{active:true}).catch(()=>{})}>{l('вкладка','tab')} {tabId}</button>
      <div class={phase.kind==='failed'?'err work-item':phase.kind==='paused'?'warn work-item':'muted work-item'}>{
        phase.kind==='run'?[phase.total?String(phase.done??0)+'/'+phase.total:l('Выполняется','Running'),phase.current,phase.failed?l('Ошибки: ','Errors: ')+phase.failed:null].filter(Boolean).join(' · ')
        :phase.kind==='paused'?[l('Пауза','Paused'),phase.total?phase.done+'/'+phase.total:null,phase.text].filter(Boolean).join(' · '):phase.kind==='ready'?l('Файл готов','File ready'):phase.kind==='done'?
          phase.warning?l('Готово с предупреждениями','Done with warnings'):l('Готово','Done'):phase.kind==='cancelled'?l('Остановлено','Stopped'):phase.text}</div>
      {phase.kind==='run'&&phase.adapter==='4pda'&&phase.runId&&<button class="link" disabled={busy} onClick={()=>void command(async()=>{
        const r=await browser.runtime.sendMessage({type:'fas/work-cancel',tabId,runId:phase.runId!} satisfies Msg) as {ok?:boolean}|undefined;
        if(!r?.ok)throw Error(l('Не удалось остановить задачу. Проверьте исходную вкладку.','Unable to stop task. Check source tab.'));
      })}>{l('Остановить экспорт','Stop export')}</button>}
    </div>)}
    {finished&&<button class="link" disabled={busy} onClick={()=>void command(async()=>{
      const r=await browser.runtime.sendMessage({type:'fas/work-clear'} satisfies Msg);
      if(!r)throw Error(l('Не удалось очистить задачи','Could not clear tasks'));
    })}>{l('Очистить завершённые задачи','Clear finished tasks')}</button>}
    {note&&<p class="err small" role="status">{note}</p>}
  </section>;
}
