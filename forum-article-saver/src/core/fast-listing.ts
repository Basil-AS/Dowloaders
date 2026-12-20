import {buildJsonCollectionBlob,formatJsonCollection} from './json-collection';
import {plainTextFromMarkdown} from './plain-text';
import {aliListingSource,aliPageKey,aliProductId,captureAli,type AliProduct} from './aliexpress';
import {wbCatalog,wbPageKey,wbProductId,parseWbListing,type WbProduct} from './wildberries';
import {ozonSku} from './ozon';
import {digitalProductId} from './digital-market';
import {safeOzonListingUrl,scanOzonListing} from './ozon-listing';
import {uaeListingMarket,uaeProductKey,scanUaeListing,type UaeProduct} from './uae-marketplaces';
import {OZON_FIELDS,ALI_FIELDS,WB_FIELDS,RETAIL_FIELDS,YANDEX_FIELDS,DIGITAL_FIELDS,withCommerceQuality,type FieldMap} from './commerce-quality';
import type {MarketId} from './marketplaces';

export const FAST_LIMIT=10000,FAST_BATCH=80,FAST_BYTES=6*1024*1024;
export interface OzonFastProduct {
  sku:string;url:string;title:string|null;source:'listing';price:null;listingPrice:number|null;listingPriceLabel:string|null;
  listingPriceBasis:'minimum'|'displayed'|null;currency:'RUB'|null;originalPrice:number|null;cardPrice:null;rating:number|null;
  reviewCount:number|null;reviewCountLabel:string|null;images:string[];observedAt:string;
}
export type FastProduct=OzonFastProduct|AliProduct|WbProduct|UaeProduct;
export interface FastSource{kind:'listing';sourceUrl:string;passId:string;position:number;observedAt:string;page?:string}
export interface FastRow{key:string;product:FastProduct;captureSource:FastSource}
export interface FastSession {
  id:string;market:MarketId;active:boolean;paused:boolean;generation:number;startedAt:string;stoppedAt:string|null;
  sourceTabId:number;scopeHash:string;sourceUrl:string;rows:FastRow[];lastError:string|null;
}
export const fastKey=(market:MarketId)=>'fastListing:'+market;
export function fastListingMarket(value:string|undefined):MarketId|null{
  if(!value)return null;
  return safeOzonListingUrl(value)?'ozon':aliListingSource(value)?'ali':wbCatalog(value)?'wb':uaeListingMarket(value);
}
/** Persist only a hash of the result-set identity, not query terms, filter
 * parameters, private location or tracking data. Pagination may continue
 * in that result set; a changed query requires a new recording. */
export function fastScope(value:string):string|null{
  const market=fastListingMarket(value);if(!market)return null;
  const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port)return null;
  const known=market==='ozon'?safeOzonListingUrl(u):market==='ali'?aliPageKey(u):market==='wb'?wbPageKey(u):null;
  const key=new URL(known??u.href);
  for(const name of [...key.searchParams.keys()]){
    if(/^(?:page|p|pageNumber|pageIndex|offset|start|skip|from|cursor|nextPage|utm_.+|cpc|clid|ref|referrer|track|tracking|rs|ogV|sponsored)$/i.test(name))key.searchParams.delete(name);
  }
  key.searchParams.sort();key.hash='';
  return u.origin+'|'+key.pathname.replace(/\/$/,'')+'?'+key.searchParams.toString();
}
export async function fastScopeHash(value:string):Promise<string|null>{
  const scope=fastScope(value);if(!scope)return null;
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(scope));
  return [...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
export function fastProductKey(p:FastProduct,market:MarketId):string|null{
  if(!p||p.source!=='listing'||typeof p.url!=='string')return null;
  if(market==='ozon'){const id=ozonSku(p.url);return id&&'sku' in p&&p.sku===id?id:null;}
  if(market==='wb'){const id=wbProductId(p.url);return id&&'id' in p&&p.id===id?id:null;}
  if(market==='ali'){const id=aliProductId(p.url);return id&&'id' in p&&p.id===id?aliPageKey(p.url):null;}
  if(market==='ggsel'||market==='plati'){const id=digitalProductId(p.url,market);return id&&'sku' in p&&p.sku===id?id:null;}
  return uaeProductKey(p.url,market);
}
const clean=(s:unknown,max=500):string|null=>typeof s==='string'&&s.trim()?s.replace(/[\u200b\u200e\u200f]/g,'').replace(/\s+/g,' ').trim().slice(0,max):null;
const money=(s:string|null):number|null=>{
  const match=s?.match(/^(?:от\s+|from\s+)?([\d\s]+(?:[.,]\d{1,2})?)\s*₽$/i);
  if(!match)return null;const n=Number(match[1]!.replace(/\s/g,'').replace(',','.'));return Number.isFinite(n)&&n>=0?n:null;
};
function ozonRows(doc:Document,url:URL,at:string):OzonFastProduct[]{
  const out:OzonFastProduct[]=[];
  scanOzonListing(doc,url,FAST_LIMIT,undefined,(c,tile)=>{
    const text=(s:string)=>clean(tile?.querySelector(s)?.textContent);
    const title=text('.tsBody500Medium,[data-testid="product-title"]')??clean(tile?.querySelector('a[href*="/product/"][title]')?.getAttribute('title'));
    const priceLabel=text('.tsHeadline500Medium,[data-testid="current-price"]');
    const listingPrice=money(priceLabel);
    const old=money(text('del,s,[data-testid="old-price"]'));
    const labels=Array.from(tile?.querySelectorAll('.tsBodyControl300XSmall')??[]).map(x=>clean(x.textContent));
    const reviews=labels.find(x=>x&&/^\d[\d\s]*\s+(?:отзыв|отзыва|отзывов)$/i.test(x))??null;
    const ratingText=labels.find(x=>x&&/^[0-5](?:[.,]\d{1,2})?$/.test(x));
    const score=ratingText?Number(ratingText.replace(',','.')):null;
    const images=[...new Set(Array.from(tile?.querySelectorAll('img')??[]).flatMap(img=>{
      try{const u=new URL(img.getAttribute('src')??'',url);return u.protocol==='https:'&&/(^|\.)ozone\.ru$/.test(u.hostname)&&!u.username&&!u.password&&!u.port&&/\/multimedia/.test(u.pathname)?[u.origin+u.pathname]:[];}catch{return [];}
    }))].slice(0,20);
    const reviewCount=reviews?Number(reviews.match(/^[\d\s]+/)?.[0]?.replace(/\s/g,'')):null;
    out.push({sku:c.sku,url:c.url,title,source:'listing',price:null,listingPrice,listingPriceLabel:listingPrice!=null?priceLabel:null,
      listingPriceBasis:listingPrice!=null?(/^от\s|^from\s/i.test(priceLabel??'')?'minimum':'displayed'):null,currency:listingPrice!=null?'RUB':null,
      originalPrice:old!=null&&listingPrice!=null&&old>listingPrice?old:null,cardPrice:null,rating:score!=null&&score<=5?score:null,
      reviewCount:reviewCount!=null&&Number.isSafeInteger(reviewCount)?reviewCount:null,reviewCountLabel:reviews,images,observedAt:at});
  });
  return out;
}
/** Strict primary-listing parsers only: no network or detail expansion. */
export function scanFastListing(doc:Document,value:string,passId:string,now=new Date()):FastRow[]{
  const market=fastListingMarket(value);if(!market)return [];
  const u=new URL(value),at=now.toISOString(),sourceUrl=u.origin+u.pathname;
  const page=['page','p','pageNumber'].map(k=>u.searchParams.get(k)).find(v=>v&&/^\d{1,6}$/.test(v))??undefined;
  const products:FastProduct[]=market==='ozon'?ozonRows(doc,u,at):market==='wb'?parseWbListing(doc,u):market==='ali'?(captureAli(doc,u,true,now)?.products??[]):scanUaeListing(doc,u,new Set(),FAST_LIMIT);
  const seen=new Set<string>(),out:FastRow[]=[];
  for(const product of products){
    const key=fastProductKey(product,market);if(!key||seen.has(key))continue;seen.add(key);
    out.push({key,product,captureSource:{kind:'listing',sourceUrl,passId,position:out.length+1,observedAt:at,...(page?{page}:{})}});
    if(out.length>=FAST_LIMIT)break;
  }
  return out;
}
export function validFastRow(row:FastRow,market:MarketId,sourceUrl:string):boolean{
  return !!row&&fastProductKey(row.product,market)===row.key&&row.captureSource?.kind==='listing'&&row.captureSource.sourceUrl===sourceUrl&&
    typeof row.captureSource.passId==='string'&&/^[\da-f-]{36}$/i.test(row.captureSource.passId)&&Number.isSafeInteger(row.captureSource.position)&&row.captureSource.position>0&&row.captureSource.position<=FAST_LIMIT&&
    typeof row.captureSource.observedAt==='string'&&Number.isFinite(Date.parse(row.captureSource.observedAt));
}
export function mergeFastRows(s:FastSession,rows:readonly FastRow[],sourceUrl:string){
  const map=new Map(s.rows.map(row=>[row.key,row])),accepted:string[]=[];let changed=false,limit=false;
  // First observation wins. Repeated rendered tiles/SPA mutations do not
  // silently overwrite the observed price or inflate the recording count.
  for(const row of rows){
    if(!validFastRow(row,s.market,sourceUrl))continue;
    if(map.has(row.key)){accepted.push(row.key);continue;}
    if(map.size>=FAST_LIMIT){limit=true;continue;}
    map.set(row.key,row);accepted.push(row.key);changed=true;
  }
  return {session:changed?{...s,rows:[...map.values()]}:s,accepted,limit:limit||map.size>=FAST_LIMIT};
}
export function fastFields(market:MarketId):FieldMap{
  return market==='ozon'?{...OZON_FIELDS,listingPrice:['listingPrice'],listingPriceBasis:['listingPriceBasis'],listingPriceLabel:['listingPriceLabel']}:
    market==='ali'?ALI_FIELDS:market==='wb'?WB_FIELDS:market==='yandexmarket'?YANDEX_FIELDS:market==='ggsel'||market==='plati'?DIGITAL_FIELDS:RETAIL_FIELDS;
}
export type FastSessionHeader=Omit<FastSession,'rows'>;
export function fastJsonHeader(s:FastSessionHeader,count:number,shop:string){
  const collection={mode:'listing_only',sessionId:s.id,startedAt:s.startedAt,stoppedAt:s.stoppedAt,active:s.active,paused:s.paused,collectedCount:count,
    detailsRequested:0,coverage:'observed_primary_results_only',completeCatalog:false,priceSemantics:'provider-native listing observations; payment conditions may be unconfirmed',lastError:s.lastError};
  return {schemaVersion:1,market:s.market,shop,exportedAt:new Date().toISOString(),collection};
}
export function fastProject(market:MarketId){
  const fields=fastFields(market);
  return (row:FastRow)=>withCommerceQuality({...row.product,captureSource:row.captureSource},fields,true);
}
function fastJsonSpec(s:FastSession,shop:string){
  return {header:fastJsonHeader(s,s.rows.length,shop),rows:s.rows,project:fastProject(s.market)};
}
export function fastMarkdownHeader(s:FastSessionHeader,count:number,ru:boolean,shop:string){
  return ['# '+shop,ru?'Режим: только выдача (без открытия карточек)':'Mode: listing only (no detail requests)',(ru?'Собрано: ':'Collected: ')+count,
    ru?'Охват: только наблюдавшиеся основные результаты; полнота каталога не подтверждена.':'Coverage: observed primary results only; catalog completeness unconfirmed.',...(s.lastError?[s.lastError]:[]),''].join('\n')+'\n';
}
export function fastMarkdownRow(p:ReturnType<ReturnType<typeof fastProject>>){
  return ['## '+(('title' in p?p.title:p.name)??p.url),'',p.url,'','~~~json',JSON.stringify(p,null,2),'~~~',''].join('\n')+'\n';
}
export function formatFastSessionFile(s:FastSession,format:'json'|'md'|'txt'|'toon',ru:boolean,shop:string):string|Promise<Blob>{
  return (format==='json'||format==='toon')?buildJsonCollectionBlob(fastJsonSpec(s,shop),undefined,format):formatFastSession(s,format,ru,shop);
}
export function formatFastSession(s:FastSession,format:'json'|'md'|'txt'|'toon',ru:boolean,shop:string){
  const spec=fastJsonSpec(s,shop);
  if((format==='json'||format==='toon'))return formatJsonCollection(spec,format)+'\n';
  const header=fastMarkdownHeader(s,s.rows.length,ru,shop);
  if(format==='txt')return plainTextFromMarkdown(header)+s.rows.map(r=>plainTextFromMarkdown(fastMarkdownRow(spec.project(r)))+'\n').join('');
  return header+s.rows.map(r=>fastMarkdownRow(spec.project(r))).join('');
}
