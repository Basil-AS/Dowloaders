import { useEffect,useState } from 'preact/hooks';
import { readUaeTab } from '../../core/pipeline';
import { UAE_MARKETS,type UaeMarketId,type UaePageCapture,type UaeProduct } from '../../core/uae-marketplaces';
import { deliverExport,deliveryLabel } from '../../core/export-delivery';
import { collectionFilename } from '../../core/collection-filename';
import { copyTextToClipboard } from '../../core/clipboard';
import type { Lang } from '../../core/types';

const esc=(x:string)=>x.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
function render(p:UaePageCapture,format:'md'|'json',ru:boolean){
  if(format==='json')return JSON.stringify(p,null,2)+'\n';
  const rows=p.products.map((x:UaeProduct)=>[
    `## ${x.name}`,``,x.sku?`- SKU: ${x.sku}`:'',`- ${ru?'Цена':'Price'}: ${x.price==null?'—':`${x.price} ${x.currency??'AED'}`}`,
    x.originalPrice!=null?`- ${ru?'Старая цена':'Original price'}: ${x.originalPrice} ${x.currency??'AED'}`:'',x.brand?`- ${ru?'Бренд':'Brand'}: ${x.brand}`:'',
    x.availability?`- ${ru?'Наличие':'Availability'}: ${x.availability}`:'',x.rating!=null?`- ${ru?'Рейтинг':'Rating'}: ${x.rating}${x.reviewCount!=null?` (${x.reviewCount})`:''}`:'',
    x.description?`- ${ru?'Описание':'Description'}: ${x.description}`:'',...Object.entries(x.specifications).map(([k,v])=>`- ${k}: ${v}`),`- URL: ${x.url}`
  ].filter(Boolean).join('\n'));
  return [`# ${p.shop} · ${p.title}`,``,`${ru?'Тип страницы':'Page type'}: ${p.pageType}`,`${ru?'Собрано':'Collected'}: ${p.observedAt}`,`${ru?'Товаров на открытой странице':'Products on the open page'}: ${p.products.length}`,``,...rows].join('\n')+'\n';
}
export function UaePanel({market,tabId,lang,format}:{market:UaeMarketId;tabId:number|null|undefined;lang:Lang;format:'md'|'json'}){
  const ru=lang==='ru',l=(r:string,e:string)=>ru?r:e;
  const [page,setPage]=useState<UaePageCapture|null|undefined>(undefined),[busy,setBusy]=useState(false),[status,setStatus]=useState('');
  const read=async()=>{if(typeof tabId!=='number')return null;const p=await readUaeTab(tabId);if(!p)throw Error(l('Не удалось прочитать страницу','Could not read this page'));return p;};
  useEffect(()=>{let live=true;setPage(undefined);setStatus('');void read().then(p=>{if(live)setPage(p);},e=>{if(live){setPage(null);setStatus(String(e?.message??e));}});return()=>{live=false;};},[tabId,market]);
  const out=()=>{if(!page)return '';const data=render(page,format,ru);const name=collectionFilename({site:UAE_MARKETS[market].label,items:page.products.map(p=>({title:p.name,id:p.sku??p.url})),startedAt:page.observedAt},format,ru);return {data,name};};
  const download=()=>{const v=out();if(!v)return;setBusy(true);void deliverExport(v.data,v.name,format).then(r=>setStatus(deliveryLabel(r,ru)),e=>setStatus(String(e))).finally(()=>setBusy(false));};
  const copy=()=>{const v=out();if(!v)return;setBusy(true);void copyTextToClipboard(v.data).then(()=>setStatus(l('Скопировано','Copied')),e=>setStatus(String(e))).finally(()=>setBusy(false));};
  return <>
    {page===undefined&&<p class="muted small">{l('Чтение открытой страницы…','Reading the open page…')}</p>}
    {page&&<><h3>{page.title}</h3><p class="muted small">{page.pageType==='product'?l('Карточка товара','Product page'):page.pageType==='listing'?l('Каталог / поиск','Catalog / search'):l('Другой раздел сайта','Other page')} · {l('товаров на странице: ','products on page: ')}{page.products.length}</p>
      {page.products.slice(0,8).map(p=><p class="small">{p.name} · {p.price==null?'—':`${p.price} ${p.currency??'AED'}`}</p>)}
      {page.products.length>8&&<p class="muted small">+{page.products.length-8}</p>}
      {page.warnings.map(x=><p class="muted small">{x}</p>)}
      {page.pageType==='listing'&&<p class="muted small">{l('Снимок охватывает только карточки, уже показанные в DOM этой страницы.','This snapshot includes only product cards currently rendered in this page DOM.')}</p>}
    </>}
    {page===null&&<p class="muted small">{l('Страница пока не содержит распознанных товаров.','No recognizable products on this page yet.')}</p>}
    <div class="actions"><button class="btn primary" disabled={!page?.products.length||busy} onClick={download}>{l('Скачать товары','Download products')}</button><button class="btn" disabled={!page?.products.length||busy} onClick={copy}>{l('Копировать','Copy')}</button><button class="btn" disabled={busy||typeof tabId!=='number'} onClick={()=>{setBusy(true);void read().then(setPage,e=>setStatus(String(e))).finally(()=>setBusy(false));}}>{l('Обновить','Refresh')}</button></div>
    {status&&<p class="small muted" role="status">{status}</p>}
  </>;
}
