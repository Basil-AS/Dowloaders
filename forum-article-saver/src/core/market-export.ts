import { collectionFilename, type ExportItem } from './collection-filename';
import { deliverExport } from './export-delivery';
import { exportRate } from './customs-export-rate';

type Products = Parameters<typeof exportRate>[0];
type Rate = Awaited<ReturnType<typeof exportRate>>;

type MarketData<T>={products:T[];sellers?:readonly {name:string|null}[];startedAt?:string};
type Renderer=(rate:Rate)=>string|Blob|Promise<string|Blob>;

/** Prepare independently of UI and delivery. The dated rate is read from
 * the local cache; no product enrichment or page requests are started. */
export async function prepareMarketExport<T extends Products[number]>(site:string,data:MarketData<T>,
  format:'md'|'txt'|'json',ru:boolean,describe:(product:T)=>ExportItem,render:Renderer){
  const name=collectionFilename({site,items:data.products.map(describe),sellers:data.sellers,startedAt:data.startedAt},format,ru);
  return {name,data:await render(await exportRate(data.products))};
}
export async function exportMarket<T extends Products[number]>(site:string,data:MarketData<T>,
  format:'md'|'txt'|'json',ru:boolean,describe:(product:T)=>ExportItem,render:Renderer){
  const result=await prepareMarketExport(site,data,format,ru,describe,render);
  return deliverExport(result.data,result.name,format);
}
