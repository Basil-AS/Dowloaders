/** Route and stable identity checks, independent of the product parser. */
export const WB_ORIGINS=['https://www.wildberries.ru/*','https://wildberries.ru/*'];
export type WbKind='product'|'store'|'listing';
export type WbCatalog='search'|'category'|'brand'|'store';
function safeUrl(input:string|URL|undefined|null):URL|null{
  try{const u=new URL(String(input));return u.protocol==='https:'&&['www.wildberries.ru','wildberries.ru'].includes(u.hostname)&&!u.username&&!u.password&&!u.port?u:null;}catch{return null;}
}
export function wbProductId(input:string|URL|undefined|null){return safeUrl(input)?.pathname.match(/^\/(?:eapteka\/)?catalog\/(\d{3,15})\/detail\.aspx\/?$/)?.[1]??null;}
export function wbStoreId(input:string|URL|undefined|null){return safeUrl(input)?.pathname.match(/^\/seller\/(\d{3,15})\/?$/)?.[1]??null;}
export function wbCatalog(input:string|URL|undefined|null):WbCatalog|null{
  const u=safeUrl(input);if(!u)return null;
  if(wbStoreId(u))return 'store';
  if(/^\/catalog\/0\/search\.aspx\/?$/.test(u.pathname))return 'search';
  if(/^\/brands\/[\w%-]+(?:\/[\w%-]+)*\/?$/.test(u.pathname))return 'brand';
  if(/^\/catalog\/[a-z][\w%-]*(?:\/[\w%-]+)*\/?$/i.test(u.pathname)&&!/^\/catalog\/(?:0|[0-9]+)(?:\/|$)/.test(u.pathname))return 'category';
  return null;
}
export function wbKind(input:string|URL|undefined|null):WbKind|null{
  return wbProductId(input)?'product':wbStoreId(input)?'store':wbCatalog(input)?'listing':null;
}
export const wbProductUrl=(id:string)=>'https://www.wildberries.ru/catalog/'+id+'/detail.aspx';
export const wbStoreUrl=(id:string)=>'https://www.wildberries.ru/seller/'+id;
export function wbPageKey(input:string|URL|undefined|null):string|null{
  const u=safeUrl(input),kind=wbKind(u);if(!u||!kind)return null;
  if(kind==='product')return wbProductUrl(wbProductId(u)!);
  const out=new URL('https://www.wildberries.ru'+u.pathname.replace(/\/$/,''));
  // transient route identity only. Do not persist search query or filters.
  for(const [k,v] of [...u.searchParams].sort(([a],[b])=>a.localeCompare(b)))
    if(/^(?:search|page|sort|brand|supplier|subject|priceU|fbrand|fsupplier|f\d+|xsubject|foriginal|discount|xpromo)$/i.test(k)&&v.length<=300)out.searchParams.append(k,v);
  return out.href;
}
