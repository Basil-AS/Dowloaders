import type { WbProduct,WbCharacteristic } from './wildberries';
const plain=(v:unknown,max=20000)=>typeof v==='string'&&v.trim()?v.trim().slice(0,max):null;
const record=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const arr=(v:unknown):unknown[]=>Array.isArray(v)?v:[];
/** Known public card.json layout. Derive only from an actual same-article image,
 * never probe host ranges or replay the site's internal catalog requests. */
export function wbMetadataUrl(p:Pick<WbProduct,'id'|'imageUrls'>):string|null{
  for(const image of p.imageUrls)try{
    const u=new URL(image);
    if(u.protocol!=='https:'||u.port||u.username||u.password||!/^(?:basket-\d+\.wbbasket\.ru|[a-z]{2,8}-basket-cdn-\d+\.geobasket\.ru)$/i.test(u.hostname))continue;
    const m=u.pathname.match(/^\/vol\d+\/part\d+\/(\d+)\/images\//);
    if(!m||m[1]!==p.id)continue;
    return u.origin+u.pathname.slice(0,u.pathname.indexOf('/images/'))+'/info/ru/card.json';
  }catch{/* malformed URL */}
  return null;
}
export function mergeWbMetadata(p:WbProduct,raw:string):WbProduct|null{
  if(raw.length>512000)return null;
  let value:Record<string,unknown>;
  try{value=record(JSON.parse(raw));}catch{return null;}
  if(String(value.nm_id??value.nmId??'')!==p.id)return null;
  const specs=new Map<string,WbCharacteristic>(p.characteristics.map(x=>[x.name,x]));
  let newSpecs=0;
  const read=(item:unknown)=>{
    const x=record(item),name=plain(x.name,300);
    const v=typeof x.value==='number'&&Number.isFinite(x.value)?String(x.value):plain(x.value,4000);
    if(!name||!v||specs.size>=300||/^(?:артикул|sku)$/i.test(name))return;
    if(!specs.has(name))newSpecs++;
    // The visible card takes precedence for conflicting mutable values.
    if(!specs.has(name))specs.set(name,{name,values:[v]});
  };
  for(const x of arr(value.options).slice(0,300))read(x);
  for(const group of arr(value.grouped_options).slice(0,50))for(const x of arr(record(group).options).slice(0,300))read(x);
  const description=p.description??plain(value.description);
  if(!description&&!newSpecs)return null;
  return {...p,description,characteristics:[...specs.values()],detailsLevel:'expanded',metadataSource:'cdn'};
}
/** Data only, no cookies, credentials, referer or JS execution. If the CDN
 * denies CORS or has changed its layout, return the original page observation. */
export async function fetchWbMetadata(p:WbProduct,fetcher:typeof fetch=fetch):Promise<WbProduct|null>{
  const url=wbMetadataUrl(p);if(!url)return null;
  try{
    const res=await fetcher(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(4500)});
    if(!res.ok||!res.body)return null;
    const reader=res.body.getReader(),decoder=new TextDecoder();
    let raw='',size=0;
    try{for(;;){
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;if(size>512000){await reader.cancel();return null;}
      raw+=decoder.decode(value,{stream:true});
    }}finally{reader.releaseLock();}
    return mergeWbMetadata(p,raw+decoder.decode());
  }catch{return null;}
}
