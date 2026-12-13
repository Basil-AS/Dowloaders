import { useEffect,useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { useConfirmDialog } from '../../ui/ConfirmDialog';
import type { Msg,WorkOverview } from '../../core/messages';
import { sendOzonControl } from '../../core/ozon-background';
import {UAE_MARKETS,type UaeMarketId} from '../../core/uae-marketplaces';

type Market={site:string;key:'ozon'|'ali'|'wb'|UaeMarketId};
const markets:Market[]=[{site:'Ozon',key:'ozon'},{site:'AliExpress',key:'ali'},{site:'Wildberries',key:'wb'},...(Object.keys(UAE_MARKETS) as UaeMarketId[]).map(key=>({key,site:UAE_MARKETS[key].label}))];
export function ActiveWorkPanel({ru}:{ru:boolean}) {
  const ask=useConfirmDialog();
  const [work,setWork]=useState<WorkOverview|null>(null);
  const [busy,setBusy]=useState(false),[note,setNote]=useState('');
  const l=(r:string,e:string)=>ru?r:e;
  const refresh=async()=>{
    const next=await browser.runtime.sendMessage({type:'fas/work'} satisfies Msg) as WorkOverview|undefined;
    setWork(next??null);
  };
  useEffect(()=>{
    let alive=true,timer:ReturnType<typeof setTimeout>;
    const poll=async()=>{
      try{
        const next=await browser.runtime.sendMessage({type:'fas/work'} satisfies Msg) as WorkOverview|undefined;
        if(alive)setWork(next??null);
      }catch{if(alive)setWork(null);}
      finally{if(alive)timer=setTimeout(()=>void poll(),1000);}
    };
    void poll();
    return()=>{alive=false;clearTimeout(timer);};
  },[]);
  const command=async(task:()=>Promise<void>)=>{
    if(busy)return;
    setBusy(true);setNote('');
    try{await task();await refresh();}
    catch(e){setNote(String((e as Error).message??e));}
    finally{setBusy(false);}
  };
  const marketCommand=async(market:Market,action:'stop'|'clear')=>{
    const msg=Object.hasOwn(UAE_MARKETS,market.key)?{type:'fas/uae-'+action,market:market.key}:{type:'fas/'+market.key+'-'+action};
    // No tab ID: stopping from another site must not capture a new card.
    const r=market.key==='ozon'?await sendOzonControl({sendMessage:m=>browser.runtime.sendMessage(m)},msg):
      await browser.runtime.sendMessage(msg) as {error?:string;session?:unknown}|undefined;
    if(!r||r.error)throw Error(r?.error??l('Фоновый обработчик недоступен','Background unavailable'));
  };
  if(!work)return null;
  const marketRows=markets.flatMap(market=>{
    const session=work.sessions?.[market.key];
    const items=work.marketplace.filter(x=>x.site===market.site);
    return session||items.length?[{market,session,items}]:[];
  });
  const active=marketRows.filter(r=>r.session?.active);
  const finished=work.tabs.some(({phase})=>phase.kind==='done'||phase.kind==='failed'||phase.kind==='cancelled');
  if(!marketRows.length&&!work.tabs.length&&!note)return null;
  return <section class="active-work" aria-label={l('Активные задачи','Active tasks')}>
    <p class="small"><strong>{l('Задачи и записи','Tasks & recordings')}</strong></p>
    {active.length>1&&<button class="btn" disabled={busy} onClick={()=>void command(async()=>{
      const results=await Promise.allSettled(active.map(({market})=>marketCommand(market,'stop')));
      const failures=results.flatMap((r,i)=>r.status==='rejected'?[active[i]!.market.site+': '+String(r.reason)]:[]);
      if(failures.length)throw Error(failures.join('; '));
    })}>{l('Остановить все записи','Stop all recordings')}</button>}
    {marketRows.map(({market,session,items})=><div key={market.key} class="small">
      <b>{market.site}</b>{session?' · '+l('собрано ','saved ')+session.count:''}
      {session&&<span class={session.paused?'warn':session.active&&session.error?'err':'muted'}> · {
        !session.active?l('остановлено','stopped'):session.paused?l('пауза','paused'):session.error?l('ошибка','error'):
        items.length?l('сбор','collecting'):l('ожидание карточек','waiting for cards')}</span>}
      {session&&(session.pending>0||session.failed>0)&&<div class="muted work-item">{l('В очереди: ','Pending: ')}{session.pending} · {l('Ошибки: ','Errors: ')}{session.failed}</div>}
      {items.slice(0,3).map(w=><div class="muted work-item" key={w.id}>
        {w.kind==='product'?l('Товар','Product'):w.kind==='store'?l('Магазин','Store'):l('Выдача','Listing')}
        {w.item?' #'+w.item:''}{w.title?' · '+w.title:''}{w.position?' · '+l('позиция ','result ')+w.position:''}
        {' · '}<button class="link" onClick={()=>void browser.tabs.update(w.tabId,{active:true}).catch(()=>{})}>{l('вкладка','tab')} {w.tabId}</button>
      </div>)}
      {items.length>3&&<div class="muted">{l('И ещё ','And ')}{items.length-3}{l(' задач',' more')}</div>}
      {session&&<div class="actions">
        {session.active?<button class="btn" disabled={busy} onClick={()=>void command(()=>marketCommand(market,'stop'))}>{l('Остановить ','Stop ')+market.site}</button>:
          <button class="link" disabled={busy} onClick={()=>ask(l('Удалить запись '+market.site+' (товары, продавцы и очередь)?','Delete '+market.site+' recording (products, sellers and queue)?'),()=>void command(()=>marketCommand(market,'clear')))}>{l('Очистить ','Clear ')+market.site}</button>}
      </div>}
    </div>)}
    {[...work.tabs.filter(x=>['run','paused','ready'].includes(x.phase.kind)),...work.tabs.filter(x=>!['run','paused','ready'].includes(x.phase.kind)).sort((a,b)=>(b.phase.updatedAt??0)-(a.phase.updatedAt??0)).slice(0,4)].map(({tabId,phase})=><div class="small" key={tabId}>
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
