import type {WorkOverview} from '../core/messages';
import {marketplaces,type MarketId} from '../core/marketplaces';

export type WorkMarket={site:string;key:MarketId};
const priority:MarketId[]=['ozon','ali','wb'];
const marketIds=Object.keys(marketplaces) as MarketId[];
const markets:WorkMarket[]=[...priority,...marketIds.filter(id=>!priority.includes(id))].map(key=>({key,site:marketplaces[key].label}));

/** A paused recording has no continuous work to poll. Storage changes,
 * phase messages and visibility restoration still wake the UI. */
export function needsWorkPolling(work:WorkOverview):boolean{
  return work.marketplace.length>0||Object.values(work.sessions??{}).some(s=>s?.active&&!s.paused)||work.tabs.some(t=>t.phase.kind==='run');
}
export function selectWorkOverview(work:WorkOverview,view:string,currentMarket?:string|null){
  const itemsBySite=new Map<string,WorkOverview['marketplace']>();
  for(const item of work.marketplace){
    const group=itemsBySite.get(item.site);
    if(group)group.push(item);else itemsBySite.set(item.site,[item]);
  }
  const rows=markets.flatMap(market=>{
    const session=work.sessions?.[market.key],items=itemsBySite.get(market.site)??[];
    return session||items.length?[{market,session,items}]:[];
  });
  const active=rows.filter(row=>row.session?.active);
  const tabs=view==='collections'?[]:work.tabs;
  const visible=rows.filter(row=>row.market.key!==currentMarket&&(row.session?.active||row.items.length));
  const archived=view==='tasks'?[]:rows.filter(row=>row.market.key!==currentMarket&&!row.session?.active&&!row.items.length);
  const running=active.filter(row=>!row.session?.paused).length+tabs.filter(t=>t.phase.kind==='run').length;
  const paused=active.filter(row=>row.session?.paused).length+tabs.filter(t=>t.phase.kind==='paused').length;
  const saved=rows.filter(row=>!!row.session&&!row.session.active).length;
  return {rows,active,tabs,visible,archived,running,paused,saved};
}
