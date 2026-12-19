import {useEffect,useState} from 'preact/hooks';
import {browser} from 'wxt/browser';
import {FastListingPanel,useFastSession} from './FastListingPanel';
import type { Lang } from '../../core/types';
import { marketplaces, type MarketId } from '../../core/marketplaces';
import { OzonPanel } from './OzonPanel';
import type { OzonProductFormat } from '../../core/ozon';
import { AliPanel } from './AliPanel';
import { WbPanel } from './WbPanel';
import { UaePanel } from './UaePanel';
import { UAE_MARKETS, type UaeMarketId } from '../../core/uae-marketplaces';
import {analysisKind,analysisFormat} from '../../core/analysis-prompt';
import {AnalysisPromptButton} from '../../ui/AnalysisPromptButton';
import {marketplacePageKind} from '../../core/marketplace-page-kind';
import {RetailFormatControl} from '../../ui/RetailFormatControl';

type Format = OzonProductFormat;
const panels = {ali:AliPanel, wb:WbPanel};
export function MarketPanel({id,lang,format,onFormat,tabId}: {
  id:MarketId; lang:Lang; format:Format; onFormat:(format:Format)=>void; tabId:number|null|undefined;
}) {
  const ru=lang==='ru',fast=useFastSession(id);
  const [mode,setMode]=useState<'full'|'fast'|null>(null);
  const [productPage,setProductPage]=useState(false);
  useEffect(()=>{setMode(null);setProductPage(false);},[id]);
  useEffect(()=>{
    let alive=true;
    if(typeof tabId!=='number'){setProductPage(false);return;}
    void browser.tabs.get(tabId).then(tab=>{if(alive)setProductPage(marketplacePageKind(id,tab.url)==='product');},()=>{if(alive)setProductPage(false);});
    return()=>{alive=false;};
  },[id,tabId]);
  // Reopening a saved listing should expose its export controls immediately.
  // The explicit full/fast selection is retained when a live recording stops.
  const selected=fast?.active?'fast':mode??(fast?'fast':'full');
  const Panel=panels[id as keyof typeof panels];
  const sharedFormat=format==='json'?'json':'md';
  const retailFormat=format==='json'?'json':format==='txt'?'txt':'md';
  return <section class={'controls market-panel'+(productPage?' has-product-page':'')} data-market={id} aria-label={marketplaces[id].label}>
    {!(id==='ozon'&&productPage)&&!(id in UAE_MARKETS)&&<header class="market-heading"><label for={id+'-format'}>{ru?'Формат':'Format'}</label>
        <select class="field" id={id+'-format'} value={sharedFormat} onChange={e=>onFormat(e.currentTarget.value==='json'?'json':'md')}>
          <option value="md">Markdown</option><option value="json">JSON</option>
        </select>
      </header>}
    {!productPage&&<div class="actions" aria-label={ru?'Режим сбора':'Capture mode'}>
      <button class={'btn'+(selected==='full'?' primary':'')} aria-pressed={selected==='full'} disabled={!!fast?.active} onClick={()=>setMode('full')}>{ru?'Полный сбор':'Full capture'}</button>
      <button class={'btn'+(selected==='fast'?' primary':'')} aria-pressed={selected==='fast'} onClick={()=>setMode('fast')}>{ru?'Только выдача':'Listing only'}</button>
    </div>}
    {selected==='fast'&&id in UAE_MARKETS&&<RetailFormatControl market={id} lang={lang} value={retailFormat} onChange={onFormat}/>}
    {selected==='fast'?<FastListingPanel market={id} tabId={tabId} session={fast} ru={ru} format={id in UAE_MARKETS?retailFormat:sharedFormat}/>:
      fast===undefined?<p class="muted small">{ru?'Чтение записи…':'Reading recording…'}</p>:
      id in UAE_MARKETS?<UaePanel market={id as UaeMarketId} tabId={tabId} lang={lang} format={retailFormat} onFormat={onFormat}/>:
      id==='ozon'?<OzonPanel tabId={tabId} lang={lang} format={format} onFormat={onFormat}/>:
      Panel&&<Panel tabId={tabId} lang={lang} format={sharedFormat} onFormat={onFormat}/>}
    <details class="market-prompt-details">
      <summary>{ru?'Промпт для ИИ':'AI analysis prompt'}</summary>
      <AnalysisPromptButton kind={analysisKind({marketplace:true})} lang={lang} format={analysisFormat(format,true)}/>
    </details>
  </section>;
}
