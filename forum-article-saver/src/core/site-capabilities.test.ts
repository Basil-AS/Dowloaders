import {describe,it,expect} from 'vitest';
import {ADAPTERS} from '../sites';
import {getSiteAdapterCapabilities,SITE_ADAPTER_CAPABILITIES} from './site-capabilities';

describe('site adapter capability inventory',()=>{
  it('reflects only registered adapter metadata and marks page-dependent modes as dynamic',()=>{
    const inventory=getSiteAdapterCapabilities(ADAPTERS);
    expect(inventory).toHaveLength(ADAPTERS.length);
    expect(inventory.map(({id})=>id)).toEqual(ADAPTERS.map(({id})=>id));
    for(const [index,adapter] of ADAPTERS.entries()){
      expect(inventory[index]).toEqual({
        id:adapter.id,
        name:adapter.name,
        kind:adapter.kind,
        paged:adapter.paged,
        hasComments:adapter.hasComments,
        fallback:adapter.fallback===true,
        modeProvider:adapter.modes?'dynamic':'none',
      });
    }
    expect(SITE_ADAPTER_CAPABILITIES).toEqual(inventory);
  });

  it('does not execute page-dependent capability functions without a page context',()=>{
    const adapter={...ADAPTERS[0]!,modes:()=>{throw Error('must not evaluate modes without page context');}};
    expect(getSiteAdapterCapabilities([adapter])[0]!.modeProvider).toBe('dynamic');
  });
});
