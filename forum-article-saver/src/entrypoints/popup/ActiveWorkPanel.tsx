import { useEffect,useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import type { Msg,WorkOverview } from '../../core/messages';
export function ActiveWorkPanel({ru}:{ru:boolean}) {
  const [work,setWork]=useState<WorkOverview|null>(null);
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
  if(!work)return null;
  const l=(r:string,e:string)=>ru?r:e;
  const marketRows=(['Ozon','AliExpress','Wildberries'] as const).flatMap(site=>{
    const count=site==='Ozon'?work.recordings.ozon:site==='AliExpress'?work.recordings.ali:work.recordings.wb;
    const items=work.marketplace.filter(x=>x.site===site);
    if(count<0&&!items.length)return [];
    const paused=site==='Ozon'?work.pauses.ozon:site==='AliExpress'?work.pauses.ali:work.pauses.wb;
    return [{site,count,items,paused}];
  });
  if(!marketRows.length&&!work.tabs.length)return null;
  return <section class="active-work" aria-label={l('Активные задачи','Active tasks')}>
    <p class="small"><strong>{l('Активные задачи','Active tasks')}</strong></p>
    {marketRows.map(({site,count,items,paused})=><div key={site} class="small">
      <b>{site}</b>{count>=0?' · '+l('собрано ','saved ')+count:''}
      {!items.length&&<span class="muted"> · {paused?l('пауза','paused'):l('ожидание карточок','waiting for cards')}</span>}
      {items.slice(0,3).map(w=><div class="muted work-item" key={w.id}>
        {w.kind==='product'?l('Товар','Product'):w.kind==='store'?l('Магазин','Store'):l('Выдача','Listing')}
        {w.item?' #'+w.item:''}{w.title?' · '+w.title:''}{w.position?' · '+l('позиция ','result ')+w.position:''}
        {' · '}<button class="link" onClick={()=>void browser.tabs.update(w.tabId,{active:true}).catch(()=>{})}>{l('вкладка','tab')} {w.tabId}</button>
      </div>)}
      {items.length>3&&<div class="muted">{l('И ещё ','And ')}{items.length-3}{l(' задач',' more')}</div>}
    </div>)}
    {work.tabs.map(({tabId,phase})=><div class="small" key={tabId}>
      <b>{phase.site??l('Экспорт','Export')}</b>{' · '}
      <button class="link" onClick={()=>void browser.tabs.update(tabId,{active:true}).catch(()=>{})}>{l('вкладка','tab')} {tabId}</button>
      <div class="muted work-item">{phase.kind==='run'?(phase.current||(phase.total?String(phase.done??0)+'/'+phase.total:l('Выполняется','Running')))
        :phase.kind==='paused'?l('Пауза','Paused'):l('Файл готов','File ready')}</div>
    </div>)}
  </section>;
}
