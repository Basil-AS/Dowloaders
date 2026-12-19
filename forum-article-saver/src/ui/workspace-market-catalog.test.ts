import {describe,expect,it} from 'vitest';
import {marketplaces} from '../core/marketplaces';
import {groupWorkspaceMarketEntries,WORKSPACE_MARKET_GROUP_ORDER} from './workspace-market-catalog';

describe('Workspace marketplace catalog',()=>{
  it('covers all registered marketplaces and follows the Figma group order',()=>{
    const entries=Object.entries(marketplaces).map(([id,value])=>({id,name:value.label}));
    const catalog=groupWorkspaceMarketEntries(entries);
    expect(catalog.groups.map(group=>group.key)).toEqual(['russia','uae']);
    expect(catalog.groups.map(group=>group.items.map(item=>item.id))).toEqual(WORKSPACE_MARKET_GROUP_ORDER.map(group=>group.ids));
    expect(catalog.unassigned).toEqual([]);
  });

  it('keeps new ungrouped adapters visible instead of dropping them',()=>{
    const catalog=groupWorkspaceMarketEntries([{id:'ozon'},{id:'future-store'}]);
    expect(catalog.groups[0]?.items.map(item=>item.id)).toEqual(['ozon']);
    expect(catalog.unassigned).toEqual([{id:'future-store'}]);
  });
});
