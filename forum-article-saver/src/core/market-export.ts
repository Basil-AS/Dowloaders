import { collectionFilename, type ExportItem } from './collection-filename';
import { deliverExport } from './export-delivery';
import { exportRate } from './customs-export-rate';
import type { JsonExportCountManifest } from './json-collection';

type Products = Parameters<typeof exportRate>[0];
type Rate = Awaited<ReturnType<typeof exportRate>>;

type MarketData<T>={products:T[];sellers?:readonly {name:string|null}[];startedAt?:string};
type Rendered=string|Blob|{data:string|Blob;countManifest?:JsonExportCountManifest};
type Renderer=(rate:Rate)=>Rendered|Promise<Rendered>;

/** Prepare independently of UI and delivery. The dated rate is read from
 * the local cache; no product enrichment or page requests are started. */
export async function prepareMarketExport<T extends Products[number]>(site:string,data:MarketData<T>,
  format:'md'|'txt'|'json'|'toon',ru:boolean,describe:(product:T)=>ExportItem,render:Renderer){
  const name=collectionFilename({site,items:data.products.map(describe),sellers:data.sellers,startedAt:data.startedAt},format,ru);
  const rendered=await render(await exportRate(data.products));
  return typeof rendered==='object'&&rendered!==null&&'data' in rendered
    ?{name,data:rendered.data,...(rendered.countManifest?{countManifest:rendered.countManifest}:{})}
    :{name,data:rendered};
}
export async function exportMarket<T extends Products[number]>(site:string,data:MarketData<T>,
  format:'md'|'txt'|'json'|'toon',ru:boolean,describe:(product:T)=>ExportItem,render:Renderer){
  const result=await prepareMarketExport(site,data,format,ru,describe,render);
  return deliverExport(result.data,result.name,format);
}
