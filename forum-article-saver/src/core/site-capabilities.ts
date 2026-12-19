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

/** Lightweight UI metadata. Keep aligned with ADAPTERS; the test below checks
 * the catalog against the real registrations without bundling parsers in UI. */
export const SITE_ADAPTER_CAPABILITIES:readonly SiteAdapterCapability[]=[
  {id:'habr',name:'Хабр',kind:'article',paged:false,hasComments:true,fallback:false,modeProvider:'none'},
  {id:'reddit',name:'Reddit',kind:'post',paged:false,hasComments:true,fallback:false,modeProvider:'none'},
  {id:'4pda',name:'4PDA',kind:'topic',paged:true,hasComments:false,fallback:false,modeProvider:'none'},
  {id:'discourse',name:'Discourse',kind:'topic',paged:true,hasComments:false,fallback:false,modeProvider:'none'},
  {id:'xenforo',name:'XenForo',kind:'topic',paged:true,hasComments:false,fallback:false,modeProvider:'none'},
  {id:'github',name:'GitHub',kind:'post',paged:false,hasComments:true,fallback:false,modeProvider:'dynamic'},
  {id:'chatgpt',name:'ChatGPT',kind:'conversation',paged:false,hasComments:false,fallback:false,modeProvider:'none'},
  {id:'claude',name:'Claude',kind:'conversation',paged:false,hasComments:false,fallback:false,modeProvider:'none'},
  {id:'gemini',name:'Gemini',kind:'conversation',paged:false,hasComments:false,fallback:false,modeProvider:'none'},
  {id:'aistudio',name:'Google AI Studio',kind:'conversation',paged:false,hasComments:false,fallback:false,modeProvider:'none'},
  {id:'deepseek',name:'DeepSeek',kind:'conversation',paged:false,hasComments:false,fallback:false,modeProvider:'none'},
  {id:'generic',name:'Web',kind:'article',paged:false,hasComments:false,fallback:true,modeProvider:'none'},
];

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
