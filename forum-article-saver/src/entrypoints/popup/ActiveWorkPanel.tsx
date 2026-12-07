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
  const marketRows=(['Ozon','AliExpress'] as const).flatMap(site=>{
    const count=site==='Ozon'?work.recordings.ozon:work.recordings.ali;
    const items=work.marketplace.filter(x=>x.site===site);
    if(count<0&&!items.length)return [];
    return [{site,count,items}];
  });
  if(!marketRows.length&&!work.tabs.length)return null;
  return <section class="active-work" aria-label={l('Активные задачи','Active tasks')}>
    <p class="small"><strong>{l('Активные задачи','Active tasks')}</strong></p>
    {marketRows.map(({site,count,items})=><div key={site} class="small">
      <b>{site}</b>{count>=0?' · '+l('собрано ','saved ')+count:''}
      {!items.length&&<span class="muted"> · {l('ожидание карточок / пауза','waiting for cards / paused')}</span>}
      {items.slice(0,3).map(w=><div class="muted work-item" key={w.id}>
        {w.kind==='product'?l('Товар','Product'):w.kind==='store'?l('Магазин','Store'):l('Выдача','Listing')}
        {w.item?' #'+w.item:''}{w.position?' · '+l('позиция ','result ')+w.position:''}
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
