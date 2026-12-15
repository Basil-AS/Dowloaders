import { collectionFilename, type ExportItem } from './collection-filename';
import { deliverExport } from './export-delivery';
import { exportRate } from './customs-export-rate';

type Products = Parameters<typeof exportRate>[0];
type Rate = Awaited<ReturnType<typeof exportRate>>;

/** Providers supply product metadata and serialization. Delivery, rates and naming are shared. */
export async function exportMarket<T extends Products[number]>(site:string, data:{
  products:T[]; sellers?:readonly {name:string|null}[]; startedAt?:string;
}, format:'md'|'json', ru:boolean, describe:(product:T)=>ExportItem, render:(rate:Rate)=>string|Blob|Promise<string|Blob>) {
  const name=collectionFilename({site,items:data.products.map(describe),sellers:data.sellers,startedAt:data.startedAt},format,ru);
  return deliverExport(await render(await exportRate(data.products)),name,format);
}
