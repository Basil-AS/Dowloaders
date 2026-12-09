import { useState } from 'preact/hooks';
import type { PricePoint } from '../../core/price-watch';
import { chartHistory,groupedHistory,priceSeriesKey,primarySegments } from '../../core/price-chart';
import { totalPricing,pricingText,comparablePricing } from '../../core/price-total';
export function PriceChart({points,ru}:{points:PricePoint[];ru:boolean}){
  const l=(r:string,e:string)=>ru?r:e;
  const [days,setDays]=useState(0),[choice,setChoice]=useState(''),[selection,setSelection]=useState<number|null>(null);
  const groups=new Map<string,PricePoint>();
  for(const p of points)if(totalPricing(p).displayAmount!=null)groups.set(priceSeriesKey(p),p);
  const newest=points.filter(p=>totalPricing(p).displayAmount!=null).slice().sort((a,b)=>b.at-a.at)[0];
  const key=groups.has(choice)?choice:'';
  const currency=(key?groups.get(key):newest)?.currency??null;
  const rows=chartHistory(points,currency,key,days);
  const series=groupedHistory(rows);
  const palette=['#138b80','#6478bd','#c48632','#b85b90','#648d3f','#9878c4'];
  const color=(k:string)=>palette[Math.max(0,[...groups.keys()].indexOf(k))%palette.length]!;
  if(!rows.length)return <p class="muted small">{l('Нет замеров с ценой','No price observations')}</p>;
  const latest=rows.at(-1)!,current=rows[Math.max(0,Math.min(rows.length-1,selection??rows.length-1))]!;
  const values=rows.flatMap(r=>[r.pricing.displayAmount,r.point.price]).filter((n):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0);
  const min=Math.min(...values),max=Math.max(...values),padding=Math.max((max-min)*.08,1);
  const lo=Math.max(0,min-padding),hi=max+padding,first=rows[0]!.point.at,last=latest.point.at;
  const left=65,right=347,top=13,bottom=141;
  const x=(at:number)=>last===first?(left+right)/2:left+(right-left)*(at-first)/(last-first);
  const y=(n:number)=>bottom-(bottom-top)*(n-lo)/(hi-lo);
  const money=(n:number|null)=>n==null?'—':n.toLocaleString(ru?'ru-RU':'en-GB',{maximumFractionDigits:2})+(latest.point.currency==='RUB'?' ₽':latest.point.currency?' '+latest.point.currency:'');
  const shortDate=(at:number)=>new Date(at).toLocaleString(ru?'ru-RU':'en-GB',new Date(first).toDateString()===new Date(last).toDateString()?{hour:'2-digit',minute:'2-digit'}:{month:'short',day:'numeric'});
  const date=(at:number)=>new Date(at).toLocaleString(ru?'ru-RU':'en-GB',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
  const source=(p:PricePoint)=>p.source==='page'?l('Вкладка','Tab'):p.source==='browser'?l('Браузер','Browser'):l('Фоновая','Background');
  const totals=rows.filter(r=>priceSeriesKey(r.point)===priceSeriesKey(latest.point)&&comparablePricing(r.pricing,latest.pricing));
  const low=Math.min(...totals.map(r=>r.pricing.displayAmount!));
  const regular=series.flatMap(([k,rs])=>{
    const segments:typeof rows[]=[];let segment:typeof rows=[];
    for(const row of rs){if(row.point.price!=null&&Number.isFinite(row.point.price))segment.push(row);else if(segment.length){segments.push(segment);segment=[];}}
    if(segment.length)segments.push(segment);
    return segments.map(group=>({k,group}));
  });
  const seriesLabel=(p:PricePoint)=>source(p)+(p.selectedOption?' · '+p.selectedOption:p.variantId?' · '+p.variantId:'')+' · '+(p.currency??'—');
  const label=pricingText(current.pricing,ru);
  return <div class="price-chart">
    <div class="price-chart-controls"><strong>{l('Динамика цен','Price history')}</strong>
      <div class="price-periods">{[[7,l('7 д','7d')],[30,l('30 д','30d')],[0,l('Всё','All')]].map(([n,name])=><button key={n} class={'btn sm'+(days===n?' selected':'')} aria-pressed={days===n} onClick={()=>{setDays(Number(n));setSelection(null);}}>{name}</button>)}</div>
    </div>
    {groups.size>1&&<div class="price-periods"><button class={'btn sm'+(!key?' selected':'')} aria-pressed={!key} onClick={()=>{setChoice('');setSelection(null);}}>{l('Все серии','All series')}</button>{[...groups].map(([k,p])=><button key={k} class={'btn sm'+(key===k?' selected':'')} aria-pressed={key===k} onClick={()=>{setChoice(k);setSelection(null);}}>{seriesLabel(p)}</button>)}</div>}
    <svg class="watch-trend price-plot" viewBox="0 0 360 169" role="img" aria-label={l('График итоговой и обычной цены','Total and regular price chart')}>
      {[0,1,2,3].map(i=>{const n=hi-(hi-lo)*i/3,yy=y(n);return <g key={i}><line x1={left} x2={right} y1={yy} y2={yy} stroke="var(--line)"/><text x={left-5} y={yy+3} text-anchor="end" fill="var(--fg-2)" font-size="9">{Math.round(n).toLocaleString(ru?'ru-RU':'en-GB')}</text></g>;})}
      {regular.map(({k,group},i)=><polyline key={i} points={group.map(r=>x(r.point.at)+','+y(r.point.price!)).join(' ')} stroke={color(k)} opacity=".55" stroke-dasharray="3 4" stroke-width="1.5" fill="none"/>)}
      {series.flatMap(([k,rs])=>primarySegments(rs).map((group,i)=>{
        const uncertain=group[0]!.pricing.total==null||group[0]!.pricing.dutyBasis==='conditional';
        return <g key={k+':'+i}><polyline points={group.map(r=>x(r.point.at)+','+y(r.pricing.displayAmount!)).join(' ')} stroke={color(k)} stroke-dasharray={uncertain?'5 4':undefined} stroke-width="2.5" stroke-linecap="round" fill="none"/>
          {group.map((r,j)=><circle key={j} cx={x(r.point.at)} cy={y(r.pricing.displayAmount!)} r={rows.length>40?1.8:3} fill={uncertain?'var(--surface)':color(k)} stroke={color(k)}><title>{date(r.point.at)} · {pricingText(r.pricing,ru).label}: {pricingText(r.pricing,ru).amount}</title></circle>)}</g>;
      }))}
      <line x1={x(current.point.at)} x2={x(current.point.at)} y1={top} y2={bottom} stroke="var(--fg-2)" opacity=".55"/>
      <circle cx={x(current.point.at)} cy={y(current.pricing.displayAmount!)} r="5" stroke="var(--surface)" stroke-width="2" fill="var(--accent)"/>
      {first!==last?<><text x={left} y="160" fill="var(--fg-2)" font-size="10">{shortDate(first)}</text><text x={right} y="160" text-anchor="end" fill="var(--fg-2)" font-size="10">{shortDate(last)}</text></>:<text x={(left+right)/2} y="160" text-anchor="middle" fill="var(--fg-2)" font-size="10">{shortDate(first)}</text>}
    </svg>
    <div class="price-series-legend small">{series.map(([k,rs])=><span key={k}><i style={{background:color(k)}}/>{seriesLabel(rs.at(-1)!.point)} ({rs.length})</span>)}</div>
    <div class="price-legend muted small"><span><i class="legend-line total"/>{l('Итоговая','Total')}</span><span><i class="legend-line regular"/>{l('Обычная','Regular')}</span><span><i class="legend-line uncertain"/>{l('Пошлина неизвестна / условно','Unknown / conditional duty')}</span></div>
    {rows.length>1&&<input class="price-scrubber" type="range" min="0" max={rows.length-1} step="1" value={rows.indexOf(current)} aria-label={l('Выбрать замер на графике','Select observation')} onInput={e=>setSelection(Number(e.currentTarget.value))}/>}
    <div class="price-chart-selection"><span class="muted small">{date(current.point.at)} · {seriesLabel(current.point)}</span><strong>{label.amount}</strong><span class="small">{label.label} · {label.payment}</span><span class="muted small">{label.duty}</span></div>
    <p class="muted small">{l('Минимум сравнимых замеров','Comparable low')}: {money(low)} · {source(latest.point)} · {rows.length}/{points.length} {ru?(rows.length%10===1&&rows.length%100!==11?'замер':[2,3,4].includes(rows.length%10)&&![12,13,14].includes(rows.length%100)?'замера':'замеров'):'observations'}</p>
  </div>;
}
