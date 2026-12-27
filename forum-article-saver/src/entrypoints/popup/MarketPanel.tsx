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
import {fastListingMarket} from '../../core/fast-listing';
import {QuickCommerceCopy} from './QuickCommerceCopy';
import {RetailFormatControl} from '../../ui/RetailFormatControl';
import {readPageContext} from '../../core/pipeline';

type Format = OzonProductFormat;
const panels = {ali:AliPanel, wb:WbPanel};
export function MarketPanel({id,lang,format,onFormat,tabId,onPageKind}: {
  id:MarketId; lang:Lang; format:Format; onFormat:(format:Format)=>void; tabId:number|null|undefined;
  onPageKind?:(kind:ReturnType<typeof marketplacePageKind>)=>void;
}) {
  const ru=lang==='ru',fast=useFastSession(id);
  const [mode,setMode]=useState<'full'|'fast'|null>(null);
  const [page,setPage]=useState<{kind:ReturnType<typeof marketplacePageKind>;listing:boolean}|null>(null);
  const productPage=page?.kind==='product';
  useEffect(()=>{setMode(null);setPage(null);},[id]);
  useEffect(()=>{
    let alive=true;
    if(typeof tabId!=='number'){setPage(null);onPageKind?.(null);return;}
    void browser.tabs.get(tabId).then(async tab=>{
      if(!alive)return;
      const kind=marketplacePageKind(id,tab.url);
      let listing=fastListingMarket(tab.url)===id;
      if(id==='ozon'&&kind!=='product'){
        const ctx=await readPageContext(tabId).catch(()=>null);
        if(!alive)return;
        if(ctx?.ozonListing)listing=true;
      }
      const resolvedKind=kind??(listing?'listing':null);
      setPage({kind:resolvedKind,listing});
      onPageKind?.(resolvedKind);
    },()=>{if(alive){setPage(null);onPageKind?.(null);}});
    return()=>{alive=false;};
  },[id,tabId,onPageKind]);
  // Reopening a saved listing should expose its export controls immediately.
  // The explicit full/fast selection is retained when a live recording stops.
  const selected=productPage?'full':fast?.active?'fast':mode??(fast?'fast':'full');
  const Panel=panels[id as keyof typeof panels];
  const sharedFormat=format==='json'||format==='toon'?format:'md';
  const retailFormat=format==='json'||format==='toon'||format==='txt'?format:'md';
  return <section class={'controls market-panel'+(productPage?' has-product-page':'')} data-market={id} aria-label={marketplaces[id].label}>
    {!productPage&&<div class="market-capture-mode">
      <label for={id+'-capture-mode'}>{ru?'Режим сбора':'Capture mode'}</label>
      <select class="field" id={id+'-capture-mode'} value={selected} onChange={e=>setMode(e.currentTarget.value==='fast'?'fast':'full')}>
        <option value="full" disabled={!!fast?.active}>{ru?'Полный сбор':'Full capture'}</option>
        <option value="fast">{ru?'Только выдача':'Listing only'}</option>
      </select>
    </div>}
    {typeof tabId==='number'&&page&&(productPage||page.listing)&&<QuickCommerceCopy key={id+':'+tabId+':'+(productPage?'product':'listing')} market={id} tabId={tabId} kind={productPage?'product':'listing'} lang={lang}/>}
    {!(id==='ozon'&&productPage)&&!(id in UAE_MARKETS)&&<header class="market-heading"><label for={id+'-format'}>{ru?'Формат':'Format'}</label>
        <select class="field" id={id+'-format'} value={sharedFormat} onChange={e=>onFormat(e.currentTarget.value==='toon'?'toon':e.currentTarget.value==='json'?'json':'md')}>
          <option value="md">Markdown</option><option value="json">JSON</option><option value="toon">TOON</option>
        </select>
      </header>}
    {selected==='fast'&&id in UAE_MARKETS&&<RetailFormatControl market={id} lang={lang} value={retailFormat} onChange={onFormat}/>}
    {selected==='fast'?<FastListingPanel market={id} tabId={tabId} session={fast} ru={ru} format={id in UAE_MARKETS?retailFormat:sharedFormat}/>:
      fast===undefined?<p class="muted small">{ru?'Чтение записи…':'Reading recording…'}</p>:
      id in UAE_MARKETS?<UaePanel market={id as UaeMarketId} tabId={tabId} lang={lang} format={retailFormat} onFormat={onFormat}/>:
      id==='ozon'?<OzonPanel tabId={tabId} lang={lang} format={format} onFormat={onFormat}/>:
      Panel&&<Panel tabId={tabId} lang={lang} format={sharedFormat} onFormat={onFormat}/>}
    {!productPage&&<div class="market-prompt-row">
      <AnalysisPromptButton kind={analysisKind({marketplace:true})} lang={lang} format={analysisFormat(format,true)} shortLabel={ru?'Промпт для ИИ':'AI prompt'}/>
    </div>}
  </section>;
}

