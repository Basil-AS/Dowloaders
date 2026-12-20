import type {RecordingCollection} from './recording-store';
import {UAE_MARKETS,type UaeMarketId,type UaeProduct} from './uae-marketplaces';
import type {UaeTask} from './uae-session-model';
import {addRetailTask,emptyRetailTaskSummary,retailCurrencyConversion,retailProject,retailRecordingHeader,type RetailRecordingMeta} from './retail-json-export';
import {retailMarkdownHeader,retailMarkdownRow} from './retail-export';
import {BlobWriter,buildJsonCollectionPagesWithManifest,verifiedExportCountManifest,type JsonExportCountManifest} from './json-collection';
import {listingCollectionFilename,type ExportItem} from './collection-filename';
import {createWorkBudget} from './cooperative-work';
import {plainTextFromMarkdown} from './plain-text';
import {ratesMatchCaptureDay,type ExchangeRates} from './exchange-rates';

type Products=RecordingCollection<RetailRecordingMeta,UaeProduct>;
type Tasks=RecordingCollection<RetailRecordingMeta,UaeTask>;

/** The two collections must come from the same authoritative revision.
 * Each iterator verifies the header before every page and at completion.
 * A changed recording never produces a partial or mixed-revision file. */
export async function exportRetailRecordingPages(products:Products,tasks:Tasks,format:'json'|'md'|'txt'|'toon',ru:boolean,rates?:ExchangeRates|null){
  const {meta,count}=products;
  if(meta.id!==tasks.meta.id||meta.market!==tasks.meta.market||products.revision!==tasks.revision)
    throw Error('RECORDING_STORAGE_EXPORT_CHANGED');
  if(!count)throw Error('EMPTY_RECORDING');
  rates=ratesMatchCaptureDay(rates,meta.startedAt,...(meta.stoppedAt?[meta.stoppedAt]:[]))?rates:null;
  const shop=UAE_MARKETS[meta.market].label,budget=createWorkBudget();
  const summary=emptyRetailTaskSummary();
  let visited=0;
  for await(const page of tasks.pages())for(const task of page){
    if(visited++>=tasks.count)throw Error('JSON_COLLECTION_COUNT');
    addRetailTask(summary,task);
    const pause=budget.checkpoint();if(pause)await pause;
  }
  if(visited!==tasks.count)throw Error('JSON_COLLECTION_COUNT');

  let first:ExportItem|undefined;
  const titles:string[]=[];
  async function* pages(){
    for await(const page of products.pages()){
      for(const row of page){
        first??={id:row.sku??row.url,title:row.name};
        if(titles.length<2&&row.name&&!titles.includes(row.name))titles.push(row.name);
      }
      yield page;
    }
  }
  let data:Blob,countManifest:JsonExportCountManifest|undefined;
  if((format==='json'||format==='toon')){
    const conversion=retailCurrencyConversion(rates);
    const result=await buildJsonCollectionPagesWithManifest({
    header:{...retailRecordingHeader(meta,shop,count,summary),...(conversion?{currencyConversion:conversion}:{})},count,pages:pages(),project:retailProject(meta.market,rates),
  },{status:meta.paused?'paused':meta.active?'running':'stopped',scope:`retail:${meta.market}${meta.mode?':'+meta.mode:''}`,revision:products.revision},budget,format);
    data=result.blob;countManifest=result.manifest;
  }
  else{
    const writer=new BlobWriter(format==='txt'?'text/plain;charset=utf-8':'text/markdown;charset=utf-8');
    const header=retailMarkdownHeader({shop,title:shop,pageType:'listing',observedAt:meta.startedAt},count,ru,rates);
    writer.append(format==='txt'?plainTextFromMarkdown(header):header);
    let seen=0;
    for await(const page of pages())for(const row of page){
      if(seen++>=count)throw Error('JSON_COLLECTION_COUNT');
      const markdown=retailMarkdownRow(row,meta.market,ru,rates)+'\n';
      writer.append(format==='txt'?plainTextFromMarkdown(markdown):markdown);
      const pause=budget.checkpoint();if(pause)await pause;
    }
    if(seen!==count)throw Error('JSON_COLLECTION_COUNT');
    data=writer.finish();
    countManifest=verifiedExportCountManifest({expected:count,written:seen},[],{
      status:meta.paused?'paused':meta.active?'running':'stopped',scope:`retail:${meta.market}${meta.mode?':'+meta.mode:''}`,revision:products.revision,
    });
  }
  return {data,name:listingCollectionFilename(shop,count,first,titles,meta.startedAt,format,ru),...(countManifest?{countManifest}:{})};
}

export async function preparePagedRetailRecording(market:UaeMarketId,id:string,format:'json'|'md'|'txt'|'toon',ru:boolean,rates?:ExchangeRates|null){
  const {openRecordingCollections}=await import('./recording-repository');
  const view=await openRecordingCollections<RetailRecordingMeta>('uaeSession:'+market,[{name:'products'},{name:'tasks'}],id);
  if(!view||view.meta.market!==market)throw Error('RECORDING_STORAGE_EXPORT_CHANGED');
  return exportRetailRecordingPages(view.collection<UaeProduct>('products'),view.collection<UaeTask>('tasks'),format,ru,rates);
}
