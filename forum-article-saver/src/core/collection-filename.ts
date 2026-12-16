import { sanitize, truncateFilename } from './filename';

export interface ExportItem {
  title: string;
  id: string;
  categories?: readonly string[];
}
export interface ExportCollection {
  site: string;
  items: readonly ExportItem[];
  sellers?: readonly {name:string|null}[];
  startedAt?: string;
}

function groupName(items: readonly ExportItem[], ru: boolean) {
  const paths = items.map(p => p.categories ?? []);
  const first = paths[0] ?? [];
  let depth = 0;
  while (first[depth] && paths.every(path => path[depth] === first[depth])) depth++;
  if (depth) return first[depth - 1]!;
  const labels = new Set(paths.map((path,i) => path.at(-1) || items[i]!.title).filter(Boolean));
  return [...labels].slice(0,2).join(' + ') || (ru ? 'Товары' : 'Products');
}

export function collectionFilename({site,items,startedAt,sellers=[]}: ExportCollection,
  format: 'md'|'json'|'csv', ru: boolean) {
  const single = items.length === 1 ? items[0] : undefined;
  const label = single ? single.title || (ru ? 'Товар' : 'Product')
    : items.length ? groupName(items,ru)
    : sellers.map(s => s.name).filter(Boolean).slice(0,2).join(' + ') || (ru ? 'Магазины' : 'Stores');
  return namedFile(site,label,single?.id,String(items.length || sellers.length),startedAt,format);
}

/** A bounded sample of distinct titles is sufficient for listing exports,
 * which do not use category paths. Retain the actual collection count. */
export function listingCollectionFilename(site:string,count:number,first:ExportItem|undefined,titles:readonly string[],startedAt:string|undefined,format:'md'|'json',ru:boolean){
  const label=count===1?(first?.title||(ru?'Товар':'Product')):titles.slice(0,2).join(' + ')||(ru?'Товары':'Products');
  return namedFile(site,label,count===1?first?.id:undefined,String(count),startedAt,format);
}
function namedFile(site:string,label:string,id:string|undefined,count:string,startedAt:string|undefined,format:'md'|'json'|'csv'){
  const stamp = startedAt?.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)?.[0].replace(/:/g,'-');
  const suffix = id!==undefined ? truncateFilename(sanitize(id),40) : count;
  // Reserve space for the identifier, timestamp and extension on byte-limited filesystems.
  return [truncateFilename(sanitize(site),36),truncateFilename(sanitize(label),136),suffix,stamp]
    .filter(Boolean).join(' - ')+'.'+format;
}
