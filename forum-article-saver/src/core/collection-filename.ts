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

/** Incremental filename metadata. Keep one common category prefix, at
 * most two distinct fallback labels and the first product identity. */
export function createCollectionNaming(site:string,startedAt?:string){
  let count=0,sellerCount=0,first:Pick<ExportItem,'title'|'id'>|undefined;
  let common:string[]=[];
  const labels:string[]=[],sellerNames:string[]=[];
  return {
    addItem(item:ExportItem){
      const path=item.categories??[];
      if(count++===0){
        first={title:item.title,id:item.id};
        for(const category of path){if(!category)break;common.push(category);}
      }else{
        let depth=0;
        while(depth<common.length&&common[depth]===path[depth])depth++;
        common.length=depth;
      }
      const label=path.at(-1)||item.title;
      if(label&&labels.length<2&&!labels.includes(label))labels.push(label);
    },
    addSeller(seller:{name:string|null}){
      sellerCount++;
      if(seller.name&&sellerNames.length<2)sellerNames.push(seller.name);
    },
    finish(format:'md'|'txt'|'json'|'toon'|'csv',ru:boolean){
      const single=count===1?first:undefined;
      const label=single?single.title||(ru?'Товар':'Product'):count?
        common.at(-1)||labels.join(' + ')||(ru?'Товары':'Products'):
        sellerNames.join(' + ')||(ru?'Магазины':'Stores');
      return namedFile(site,label,single?.id,String(count||sellerCount),startedAt,format);
    },
  };
}

export function collectionFilename({site,items,startedAt,sellers=[]}:ExportCollection,format:'md'|'txt'|'json'|'toon'|'csv',ru:boolean){
  const naming=createCollectionNaming(site,startedAt);
  for(const item of items)naming.addItem(item);
  for(const seller of sellers)naming.addSeller(seller);
  return naming.finish(format,ru);
}

/** A bounded sample of distinct titles is sufficient for listing exports,
 * which do not use category paths. Retain the actual collection count. */
export function listingCollectionFilename(site:string,count:number,first:ExportItem|undefined,titles:readonly string[],startedAt:string|undefined,format:'md'|'txt'|'json'|'toon',ru:boolean){
  const label=count===1?(first?.title||(ru?'Товар':'Product')):titles.slice(0,2).join(' + ')||(ru?'Товары':'Products');
  return namedFile(site,label,count===1?first?.id:undefined,String(count),startedAt,format);
}
function namedFile(site:string,label:string,id:string|undefined,count:string,startedAt:string|undefined,format:'md'|'txt'|'json'|'toon'|'csv'){
  const stamp = startedAt?.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)?.[0].replace(/:/g,'-');
  const suffix = id!==undefined ? truncateFilename(sanitize(id),40) : count;
  // Reserve space for the identifier, timestamp and extension on byte-limited filesystems.
  return [truncateFilename(sanitize(site),36),truncateFilename(sanitize(label),136),suffix,stamp]
    .filter(Boolean).join(' - ')+'.'+format;
}
