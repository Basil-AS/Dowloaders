/** Product-only extraction shared by static and rendered Ozon documents. */
type Dict=Record<string,unknown>;
const obj=(v:unknown):Dict=>v&&typeof v==='object'&&!Array.isArray(v)?v as Dict:{};
const arr=(v:unknown):unknown[]=>Array.isArray(v)?v:[v];
const compact=(v:string)=>v.replace(/\s+/g,' ').trim();
const state=(el:Element):Dict=>{try{return obj(JSON.parse(el.getAttribute('data-state')??''));}catch{return {};}};
const couponRe=/купон|промокод|coupon|promo\s*code/i;

export function extractOzonImages(doc:Document,schema:unknown,gallery:Dict,sku:string):string[]{
  const urls=new Set<string>();
  const add=(raw:unknown)=>{
    const value=typeof raw==='string'?raw:obj(raw).src??obj(raw).url??obj(raw).contentUrl??obj(raw).image;
    if(typeof value!=='string')return;
    try{
      const u=new URL(value.startsWith('//')?'https:'+value:value);
      if(u.protocol!=='https:'||u.username||u.password||u.port||!/(^|\.)ozone\.ru$|(^|\.)ozonusercontent\.com$/i.test(u.hostname))return;
      // Do not include profile avatars, payment icons, recommendations or tracking pixels.
      if(!/\/(?:multimedia[^/]*|product-service-meta-media)\//i.test(u.pathname)&&!/\.(?:jpe?g|png|webp|avif)$/i.test(u.pathname))return;
      u.search='';u.hash='';
      if(urls.size<60)urls.add(u.href);
    }catch{/* Saved local filenames and non-URL strings are not usable image URLs. */}
  };
  if(gallery.sku==null||String(gallery.sku)===sku){
    add(gallery.coverImage);
    arr(gallery.images).forEach(add);
  }
  arr(schema).forEach(add);
  if(!urls.size){
    const root=doc.querySelector('[data-widget="webGallery"]');
    for(const img of root?.querySelectorAll('img[alt]')??[]){
      if(!img.getAttribute('alt')?.trim())continue;
      for(const attr of ['data-src','src']){
        const value=img.getAttribute(attr);
        if(value&&/\/multimedia[^/]*\//i.test(value))add(value);
      }
    }
  }
  return [...urls];
}

/** Copy only explicit coupon display labels from dedicated product widgets.
 * No arbitrary state dumps, account-wide coupons, codes from checkout or user identifiers. */
export function extractOzonCoupons(doc:Document):string[]{
  const terms=new Set<string>();
  const add=(value:unknown)=>{
    if(typeof value!=='string')return;
    const s=compact(value);
    if(!s||s.length>400||!couponRe.test(s)||/личный кабинет|ваш (?:адрес|телефон|e-mail)|получатель|@/i.test(s))return;
    if(terms.size<12)terms.add(s);
  };
  const names=['webCoupon','webCoupons','webProductCoupon','webProductCoupons','webCouponBanner','webCouponInfo','webCouponBadge'];
  for(const name of names){
    for(const el of doc.querySelectorAll('[data-widget="'+name+'"]'))add(el.textContent);
    for(const el of doc.querySelectorAll('[id^="state-'+name+'-"][data-state]')){
      const labels:string[]=[];
      const walk=(x:unknown,depth=0)=>{
        if(depth>5||labels.length>30)return;
        if(typeof x==='string'){if(x.trim()&&x.length<=180)labels.push(compact(x));return;}
        if(Array.isArray(x)){x.slice(0,20).forEach(v=>walk(v,depth+1));return;}
        for(const k of ['title','subtitle','description','terms','conditions','text','textRs','content','label','items','coupons','coupon','badge','value']){
          if(k in obj(x))walk(obj(x)[k],depth+1);
        }
      };
      walk(state(el));add([...new Set(labels)].join(' '));
    }
  }
  for(const el of doc.querySelectorAll('[data-widget="webPrice"] [class*="oupon"]'))add(el.textContent);
  return [...terms];
}

export {labelledComposition} from './commerce-quality';

/** Only labelled expansion controls inside known product detail sections. */
export function ozonDetailExpanders(doc:Document):HTMLElement[]{
  const roots='[id^="section-description"],[id^="section-characteristics"],[data-widget="webDescription"],[data-widget="webProductDescription"],[data-widget="webFullCharacteristics"],[data-widget="webCharacteristics"],[data-widget="webProductCharacteristics"]';
  return [...doc.querySelectorAll<HTMLElement>(roots.split(',').flatMap(s=>[s+' button',s+' [role="button"]']).join(','))]
    .filter(el=>!!el.closest(roots)&&!el.hasAttribute('disabled')&&el.getAttribute('aria-expanded')!=='true'&&
      /^(?:показать полностью|показать (?:все )?характеристики|все характеристики|показать состав|show more|show all specifications|read more)$/i.test(compact(el.textContent??'')));
}
export function ozonDetailsState(doc:Document,url:URL):'observed'|'deferred'|'unconfirmed'{
  const has=(selector:string)=>Array.from(doc.querySelectorAll(selector)).some(el=>compact(el.textContent??'').length>20);
  const description=has('[data-widget="webDescription"],[data-widget="webProductDescription"],[id^="section-description"]');
  const specs=has('[data-widget="webCharacteristics"],[data-widget="webFullCharacteristics"],[data-widget="webProductCharacteristics"],[id^="section-characteristics"]');
  if(ozonDetailExpanders(doc).length)return 'deferred';
  if(description&&specs)return 'observed';
  for(const el of doc.querySelectorAll('[id^="state-paginator-"][data-state]')){
    const data=state(el);
    if(typeof data.nextPage!=='string')continue;
    try{
      const next=new URL(data.nextPage,url);
      const sku=url.pathname.match(/-(\d+)\/?$|\/product\/(\d+)\/?$/);
      const other=next.pathname.match(/-(\d+)\/?$|\/product\/(\d+)\/?$/);
      if(next.origin===url.origin&&sku&&other&&(sku[1]??sku[2])===(other[1]??other[2])&&
         (data.layoutContainer==='pdpPage2column'||next.searchParams.get('layout_container')==='pdpPage2column'))return 'deferred';
    }catch{/* Ignore unknown pagination state. Never request or export this URL. */}
  }
  return 'unconfirmed';
}
