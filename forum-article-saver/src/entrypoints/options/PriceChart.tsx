import { useEffect,useMemo,useRef,useState } from 'preact/hooks';
import type { PricePoint } from '../../core/price-watch';
import { chartHistory,groupedHistory,priceSeriesKey,primarySegments,observationKey,selectedObservation,nearestObservation,comparableRange,chartVariantDisplay,chartGeometry,chartAxisPrice,chartAxisDate,latestPriceObservation } from '../../core/price-chart';
import { totalPricing,pricingText } from '../../core/price-total';
const seriesColors = [
  'var(--series-teal)', 'var(--series-blue)', 'var(--series-amber)',
  'var(--series-pink)', 'var(--series-green)', 'var(--series-violet)',
];

export function PriceChart({points,ru}:{points:PricePoint[];ru:boolean}){
  const l=(r:string,e:string)=>ru?r:e;
  const [days,setDays]=useState(0),[choice,setChoice]=useState(''),[selection,setSelection]=useState<string|null>(null);
  const [hover,setHover]=useState<string|null>(null),[width,setWidth]=useState(640),[regularVisible,setRegularVisible]=useState(true);
  const plot=useRef<HTMLDivElement>(null);
  const hasData=useMemo(()=>points.some(p=>Number.isFinite(p.at)&&totalPricing(p).amount!=null),[points]);
  useEffect(()=>{
    const el=plot.current;if(!el)return;
    const measure=()=>{const n=Math.floor(el.getBoundingClientRect().width);if(n>0)setWidth(n);};
    measure();const observer=new ResizeObserver(measure);observer.observe(el);return()=>observer.disconnect();
  },[hasData]);
  const groups=useMemo(()=>{
    const map=new Map<string,PricePoint>();
    for(const p of points)if(totalPricing(p).amount!=null&&Number.isFinite(p.at)){
      const k=priceSeriesKey(p),old=map.get(k);if(!old||p.at>=old.at)map.set(k,p);
    }return map;
  },[points]);
  const newest=useMemo(()=>latestPriceObservation(points),[points]);
  const key=groups.has(choice)?choice:'';
  const currency=(key?groups.get(key):newest)?.currency??null;
  const rows=useMemo(()=>chartHistory(points,currency,key,days),[points,currency,key,days]);
  const series=useMemo(()=>groupedHistory(rows),[rows]);
  const colors=useMemo(()=>new Map([...groups.keys()].map((k,i)=>[k,seriesColors[i%seriesColors.length]!])),[groups]);
  const color=(k:string)=>colors.get(k)??seriesColors[0]!;
  const atTime=useMemo(()=>{const map=new Map<number,typeof rows>();for(const row of rows){const group=map.get(row.point.at)??[];group.push(row);map.set(row.point.at,group);}return map;},[rows]);
  const segments=useMemo(()=>series.flatMap(([k,rs])=>primarySegments(rs).map((group,i)=>({k,group,i}))),[series]);
  if(!rows.length)return <p class="muted small">{l('Нет замеров с ценой','No price observations')}</p>;
  const latest=rows.at(-1)!,current=selectedObservation(rows,hover??selection)!,pinned=selectedObservation(rows,selection)!;
  const historical=!!newest&&observationKey(current.point)!==observationKey(newest);
  const values=rows.flatMap(r=>[r.pricing.amount,regularVisible?r.point.price:null]).filter((n):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0);
  const min=Math.min(...values),max=Math.max(...values),padding=Math.max((max-min)*.09,max*.002,1);
  const lo=Math.max(0,min-padding),hi=max+padding,first=rows[0]!.point.at,last=latest.point.at;
  const locale=ru?'ru-RU':'en-GB';
  const axisLabels=[0,1,2,3].map(i=>chartAxisPrice(hi-(hi-lo)*i/3,locale,(hi-lo)/3));
  const {width:w,height:h,left,right,top,bottom}=chartGeometry(width,Math.max(...axisLabels.map(label=>label.length)));
  const x=(at:number)=>last===first?(left+right)/2:left+(right-left)*(at-first)/(last-first);
  const y=(n:number)=>bottom-(bottom-top)*(n-lo)/(hi-lo);
  const money=(n:number|null)=>n==null?'—':n.toLocaleString(ru?'ru-RU':'en-GB',{maximumFractionDigits:2})+(latest.point.currency==='RUB'?' ₽':latest.point.currency?' '+latest.point.currency:'');
  const shortDate=(at:number)=>chartAxisDate(at,first,last,locale,w>=700);
  const date=(at:number)=>new Date(at).toLocaleString(ru?'ru-RU':'en-GB',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
  const source=(p:PricePoint)=>p.source==='page'?l('Вкладка','Tab'):p.source==='browser'?l('Браузер','Browser'):l('Фоновая','Background');
  const range=comparableRange(rows,latest);
  const regular=series.flatMap(([k,rs])=>{
    const segments:typeof rows[]=[];let segment:typeof rows=[];
    for(const row of rs){if(row.point.price!=null&&Number.isFinite(row.point.price)&&row.point.price>=0)segment.push(row);else if(segment.length){segments.push(segment);segment=[];}}
    if(segment.length)segments.push(segment);
    return segments.filter(group=>group.some(r=>r.point.price!==r.pricing.amount)).map(group=>({k,group}));
  });
  const seriesLabel=(p:PricePoint)=>[source(p),chartVariantDisplay(p,points,ru),p.currency??'—'].filter(Boolean).join(' · ');
  const label=pricingText(current.pricing,ru);
  const reset=()=>{setSelection(null);setHover(null);};
  const allLatest=()=>{setChoice('');reset();};
  const pick=(event:PointerEvent,pin:boolean)=>{
    if(!pin&&event.pointerType!=='mouse'&&event.pointerType!=='pen')return;
    const rect=(event.currentTarget as SVGSVGElement).getBoundingClientRect();
    const px=(event.clientX-rect.left)*w/Math.max(1,rect.width);
    const at=first+(last-first)*Math.max(0,Math.min(1,(px-left)/(right-left)));
    const nearest=nearestObservation(rows,at);if(!nearest)return;
    const py=(event.clientY-rect.top)*h/Math.max(1,rect.height);
    const row=(atTime.get(nearest.point.at)??[nearest]).reduce((best,r)=>Math.abs(y(r.pricing.amount!)-py)<Math.abs(y(best.pricing.amount!)-py)?r:best,nearest);
    const selected=observationKey(row.point,row.pricing);
    if(pin){setSelection(selected);setHover(null);}else setHover(previous=>previous===selected?previous:selected);
  };
  const keyboard=(event:KeyboardEvent)=>{
    const index=rows.indexOf(pinned);let next=index;
    switch(event.key){case 'ArrowLeft':case 'ArrowDown':next--;break;case 'ArrowRight':case 'ArrowUp':next++;break;case 'Home':next=0;break;case 'End':next=rows.length-1;break;case 'Escape':reset();return;default:return;}
    event.preventDefault();setHover(null);setSelection(observationKey(rows[Math.max(0,Math.min(rows.length-1,next))]!.point));
  };
  const timeTicks=last===first?[first]:[first,...(w>=700?[first+(last-first)/3,first+2*(last-first)/3]:[]),last];

  return <div class="price-chart">
    <div class="price-chart-controls"><strong>{l('Динамика цен','Price history')} <span class="muted small">· {rows.length}/{points.length}</span></strong>
      <div class="price-periods">{[[7,l('7 д','7d')],[30,l('30 д','30d')],[0,l('Всё','All')]].map(([n,name])=><button key={n} class={'btn sm'+(days===n?' selected':'')} aria-pressed={days===n} onClick={()=>{setDays(Number(n));reset();}}>{name}</button>)}</div>
    </div>
    {groups.size>1&&<div class="price-periods price-series-controls"><button class={'btn sm'+(!key?' selected':'')} aria-pressed={!key} onClick={allLatest}>{l('Все серии','All series')}</button>{[...groups].map(([k,p])=><button key={k} class={'btn sm'+(key===k?' selected':'')} aria-pressed={key===k} onClick={()=>{setChoice(k);reset();}} title={seriesLabel(p)}><i class="price-series-dot" style={{background:color(k)}}/>{seriesLabel(p)}</button>)}</div>}
    <div class="price-plot-wrap" ref={plot}><svg class="watch-trend price-plot" viewBox={'0 0 '+w+' '+h} style={{height:h+'px'}} role="group" tabIndex={0} aria-label={l('График цен: наведите курсор или используйте стрелки, нажмите для фиксации замера','Price chart: hover or use arrow keys; click to pin an observation')} onKeyDown={keyboard} onPointerMove={e=>pick(e,e.pointerType!=='touch'&&e.buttons===1)} onPointerLeave={()=>setHover(null)} onPointerDown={e=>pick(e,true)}>
      {[0,1,2,3].map(i=>{const n=hi-(hi-lo)*i/3,yy=y(n);return <g key={i}><line x1={left} x2={right} y1={yy} y2={yy} stroke="var(--line)"/><text x={left-8} y={yy+4} text-anchor="end" fill="var(--fg-2)" font-size="11">{axisLabels[i]}</text></g>;})}
      {regularVisible&&regular.map(({k,group},i)=><polyline key={i} points={group.map(r=>x(r.point.at)+','+y(r.point.price!)).join(' ')} stroke={color(k)} stroke-dasharray="3 4" stroke-width="1.5" fill="none"/>)}
      {segments.map(({k,group,i})=>{
        return <g key={k+':'+i}><polyline points={group.map(r=>x(r.point.at)+','+y(r.pricing.amount!)).join(' ')} stroke={color(k)} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
          {group.map((r,j)=><circle key={j} cx={x(r.point.at)} cy={y(r.pricing.amount!)} class="price-observation" r={rows.length>40?1.5:2.7} fill={color(k)} stroke={color(k)}><title>{date(r.point.at)} · {l('Цена оплаты','Payment price')}: {money(r.pricing.amount)}</title></circle>)}</g>;
      })}
      <line x1={x(current.point.at)} x2={x(current.point.at)} y1={top} y2={bottom} stroke="var(--fg-2)" stroke-dasharray="3 3" opacity=".65" pointer-events="none"/>
      <circle pointer-events="none" class="price-current" cx={x(current.point.at)} cy={y(current.pricing.amount!)} r="4.5" stroke="var(--surface)" stroke-width="2" fill={color(priceSeriesKey(current.point))}/>
      {timeTicks.map((at,i)=><text key={i} x={x(at)} y={h-7} text-anchor={timeTicks.length===1?'middle':i===0?'start':i===timeTicks.length-1?'end':'middle'} fill="var(--fg-2)" font-size="11">{shortDate(at)}</text>)}
    </svg></div>
    <div class="price-legend muted small"><span><i class="legend-line total"/>{l('Цена оплаты без пошлины','Payment price before duty')}</span>
      <label><input type="checkbox" checked={regularVisible} onChange={e=>setRegularVisible(e.currentTarget.checked)}/>{l('Обычная без пошлины','Regular before duty')}</label>
    </div>
    <div class="price-chart-selection" data-historical={historical?'true':'false'}>
      <div class="price-chart-amount"><span class="muted small">{historical?l('Исторический замер','Historical observation'):l('Последний замер','Latest observation')} · {date(current.point.at)}</span><strong>{money(current.pricing.amount)}</strong></div>
      <div class="price-chart-breakdown small"><span>{l('Цена оплаты','Payment price')} · {label.payment}</span><span class="muted">{label.label}: {label.amount} · {label.duty}</span><span class="muted">{seriesLabel(current.point)}</span></div>
      {historical&&<button class="btn sm price-latest" onClick={allLatest}>{l('К последнему','Latest')}</button>}
    </div>
    {range&&<p class="muted small price-chart-stats">{l('Мин. / макс. сравнимых','Comparable min / max')}: {money(range.low)} / {money(range.high)} · {range.count} {l('зам.','obs.')}</p>}
  </div>;
}
