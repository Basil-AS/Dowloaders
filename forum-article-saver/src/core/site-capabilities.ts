import type {SiteAdapter} from './types';

/** Runtime inventory for diagnostics and QA. `modes` are page-dependent, so
 * this registry reports whether an adapter can provide modes rather than
 * inventing a static list that may not apply to the current page. */
export type SiteAdapterCapability={
  id:string;
  name:string;
  kind:SiteAdapter['kind'];
  paged:boolean;
  hasComments:boolean;
  fallback:boolean;
  modeProvider:'dynamic'|'none';
};

export function getSiteAdapterCapabilities(adapters:readonly SiteAdapter[]):SiteAdapterCapability[]{
  return adapters.map(adapter=>({
    id:adapter.id,
    name:adapter.name,
    kind:adapter.kind,
    paged:adapter.paged,
    hasComments:adapter.hasComments,
    fallback:adapter.fallback===true,
    modeProvider:adapter.modes?'dynamic':'none',
  }));
}
