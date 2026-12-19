import {watchMinutes,type Watch,type WatchMinutes} from '../core/price-watch';

export type WatchFilter='all'|'checking'|'errors'|'manual';
export const WATCH_PAGE_SIZE=12;
export const watchInProgress=(w:Watch,now:number)=>!!w.checkingAt&&now-w.checkingAt<120000&&w.checkingAt>=w.checked;

type Query={query:string;market:string;filter:WatchFilter;page:number;now:number;minutes:WatchMinutes;checking:ReadonlySet<string>};

/** A read-only view over the complete snapshot. Export never uses these rows. */
export function selectWatchPage(items:readonly Watch[],q:Query){
  const needle=q.query.trim().toLocaleLowerCase();
  const matches=items.filter(w=>{
    if(q.market&&w.market!==q.market)return false;
    if(needle&&![w.title,w.id,w.market,w.url].some(value=>value.toLocaleLowerCase().includes(needle)))return false;
    if(q.filter==='checking')return q.checking.has(w.id)||watchInProgress(w,q.now);
    if(q.filter==='errors')return !!w.error;
    if(q.filter==='manual')return watchMinutes(w,q.minutes)===0;
    return true;
  });
  const total=matches.length,pages=Math.max(1,Math.ceil(total/WATCH_PAGE_SIZE));
  const page=Math.min(pages,Math.max(1,Number.isFinite(q.page)?Math.floor(q.page):1));
  return {rows:matches.slice((page-1)*WATCH_PAGE_SIZE,page*WATCH_PAGE_SIZE),total,pages,page};
}
