import { domToText, type TextOpts } from '../core/html';
import { safeRichHtml } from '../core/rich-html';
import type { Ctx, ExtractOptions, Item, ParsedDoc, SiteAdapter } from '../core/types';

const ROLES = ['user','assistant'] as const;
type Role = typeof ROLES[number];
const role = (v: unknown): v is Role => ROLES.includes(v as Role);
const selector = '[data-message-author-role],li[data-message-role],[data-chatgpt-search-unit-key$=":user"],[data-chatgpt-search-unit-key$=":assistant"]';
const sleep = (ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
export function chatTarget(url: URL): {id:string;shared:boolean}|null {
  if(url.protocol!=='https:'||!['chatgpt.com','chat.openai.com'].includes(url.hostname))return null;
  const m=url.pathname.match(/^\/(?:g\/[^/]+\/)?(c|share)\/([a-z0-9-]{8,})\/?$/i);
  return m?{id:m[2]!,shared:m[1]==='share'}:null;
}
const msgRole=(el:Element)=>el.getAttribute('data-message-author-role')??el.getAttribute('data-message-role')??el.getAttribute('data-chatgpt-search-unit-key')?.split(':').pop();
const idOf=(el:Element)=>el.getAttribute('data-message-id')??el.getAttribute('data-chatgpt-selection-message-id')??el.getAttribute('data-chatgpt-search-message-ids')?.split(/\s+/)[0]??el.id??'';

function cleanVisible(root: Element): Element {
  const clone=root.cloneNode(true) as Element;
  // Preserve the images inside UI buttons, but not the controls themselves.
  clone.querySelectorAll('button').forEach(b=>{
    if(b.matches('[data-user-message-bubble]')||b.querySelector('img')||b.hasAttribute('download')){
      const div=clone.ownerDocument.createElement('div');div.append(...Array.from(b.childNodes));b.replaceWith(div);
    }else b.remove();
  });
  clone.querySelectorAll('script,style,svg,[data-message-actions],[data-assistant-message-actions],[data-message-content-controls],[data-message-attribution],[data-conversation-role], [data-message-intervention], [popover], [hidden], [aria-hidden="true"]:not(.katex-mathml):not(.katex-html), [data-testid*="copy"]').forEach(n=>n.remove());
  // Math wrapper contains both visual and semantic copies; the shared converter handles TeX.
  // Never inspect hidden state, tool traces, private reasoning or app hydration.
  // Public transcripts wrap each message in a list item; that is not a content list.
  if (clone.tagName.toLowerCase() === 'li') {
    const div = clone.ownerDocument.createElement('div'); div.append(...Array.from(clone.childNodes)); return div;
  }
  return clone;
}

export function visibleMessages(doc: Document, url: URL, o: ExtractOptions): Item[] {
  const roots=Array.from(doc.querySelectorAll('main '+selector.split(',').join(',main ')));
  const selected=roots.filter(el=>role(msgRole(el))&&!roots.some(parent=>parent!==el&&parent.contains(el)&&role(msgRole(parent))));
  // A generated image in the newer transcript can be rendered as a bare media unit.
  const media=Array.from(doc.querySelectorAll('main [data-chatgpt-search-message-ids]:not([data-chatgpt-search-unit-key])')).filter(el=>el.querySelector('img')&&!selected.some(parent=>parent.contains(el)));
  const ordered=[...selected,...media].sort((a,b)=>a===b?0:a.compareDocumentPosition(b)&4?-1:1);
  const opts:Partial<TextOpts>={mode:o.format==='txt'?'text':'md',links:o.links,images:o.images,attachments:o.attachments,collectResource:o.collectResource,preserveWhitespace:true};
  const items:Item[]=[];
  for(const [index,el] of ordered.entries()){
    if(el.closest('[hidden], [aria-hidden="true"]'))continue;
    const r=msgRole(el)??'assistant';if(!role(r))continue;
    const clone=cleanVisible(el);
    // Images in a gallery may appear as both a preview and a thumbnail.
    const seen=new Set<string>();
    clone.querySelectorAll('img').forEach(img=>{
      const key=img.getAttribute('src')??'';if(!key||seen.has(key))img.remove();else seen.add(key);
    });
    const text=domToText(clone,opts);
    if(!text.trim()&&!clone.querySelector('img'))continue;
    const date=el.querySelector('time[datetime]')?.getAttribute('datetime')??el.getAttribute('data-message-timestamp')??'';
    const id=idOf(el)||el.querySelector('[data-message-id]')?.getAttribute('data-message-id')||'dom-'+index+'-'+text.slice(0,120);
    const previous=items.at(-1);
    items.push({id,role:r,author:r==='user'?(o.lang==='ru'?'Пользователь':'User'):'ChatGPT',date,score:null,level:0,replyTo:null,...(previous&&{parentId:previous.id}),text,...(o.format==='html'&&{html:safeRichHtml(clone,opts,url)})});
  }
  return items;
}

/** Bounded sweep of the conversation scroller; restore exact position even on failure. */
async function sweep(ctx:Ctx,o:ExtractOptions,progress:(p:{done:number;total:number})=>void):Promise<{items:Item[];partial:boolean}>{
  const {doc,url}=ctx;
  const first=visibleMessages(doc,url,o);
  const root=doc.querySelector<HTMLElement>('[data-app-action-timeline-scroll], [data-swipable-detail-body], main [class*="overflow-y-auto"]');
  if(!root||root.scrollHeight<=root.clientHeight+10||!root.clientHeight)return {items:first,partial:false};
  const saved=root.scrollTop, reversed=doc.defaultView?.getComputedStyle(root).flexDirection==='column-reverse';
  const collected=new Map<string,Item>();let partial=false;
  const min=()=>reversed?Math.min(0,root.clientHeight-root.scrollHeight):0;
  const max=()=>reversed?0:Math.max(0,root.scrollHeight-root.clientHeight);
  try{
    root.scrollTop=min();await sleep(250);
    let pos=root.scrollTop, stalls=0;const deadline=Date.now()+25000;
    for(let i=0;i<180;i++){
      if(Date.now()>deadline){partial=true;break;}
      for(const row of visibleMessages(doc,url,o))collected.set(row.id,row);
      progress({done:i+1,total:Math.max(i+2,Math.ceil((max()-min())/Math.max(1,root.clientHeight*.65)))});
      if(pos>=max()-5)break;
      root.scrollTop=Math.min(max(),pos+Math.max(100,root.clientHeight*.65));
      await sleep(140);
      if(root.scrollTop<=pos+1){if(++stalls>=4){partial=true;break;}}else stalls=0;
      pos=root.scrollTop;
      if(i===179)partial=true;
    }
  }finally{root.scrollTop=saved;}
  for(const row of first)if(!collected.has(row.id))collected.set(row.id,row);
  return {items:[...collected.values()].map((row,i,all)=>({...row,parentId:all[i-1]?.id})),partial};
}

type Dict=Record<string,unknown>;
const obj=(x:unknown):Dict=>x&&typeof x==='object'&&!Array.isArray(x)?x as Dict:{};
const str=(x:unknown)=>typeof x==='string'?x:'';
/** Only ordinary user messages and explicitly final assistant responses. Never retain raw API payloads. */
export function publicMessageTree(value:unknown,visible:Item[],lang:ExtractOptions['lang']):Item[]|null {
  const top=obj(value), conversation=obj(top.conversation??top.data??value);
  const mapping=obj(conversation.mapping), current=str(conversation.current_node);
  if(!current||!mapping[current])return null;
  const visibleById=new Map(visible.map(i=>[i.id,i]));
  const chain:string[]=[];const visited=new Set<string>();let key=current;
  while(key&&mapping[key]&&!visited.has(key)&&chain.length<20000){
    visited.add(key);chain.push(key);key=str(obj(mapping[key]).parent);
  }
  if(key&&visited.has(key))return null;
  chain.reverse();
  const output:Item[]=[];
  const make=(key:string,branch:boolean):Item|null=>{
    const node=obj(mapping[key]),m=obj(node.message),id=str(m.id)||key,author=obj(m.author),r=author.role;
    if(!role(r))return null;
    const meta=obj(m.metadata),content=obj(m.content);
    if(meta.is_visually_hidden_from_conversation||meta.is_hidden||m.channel==='analysis'||m.channel==='commentary'||(m.recipient&&m.recipient!=='all'))return null;
    const existing=visibleById.get(id);
    if(existing)return {...existing,parentId:str(node.parent)||undefined,...(branch&&{branch:true})};
    if(r==='assistant'&&m.channel!=='final')return null;
    if(content.content_type!=='text'&&content.content_type!=='multimodal_text')return null;
    const parts=Array.isArray(content.parts)?content.parts:[];
    const text=parts.filter((p):p is string=>typeof p==='string').join('\n\n');
    if(!text.trim())return null;
    const ts=typeof m.create_time==='number'?new Date(m.create_time*1000):null;
    return {id,role:r,author:r==='user'?(lang==='ru'?'Пользователь':'User'):'ChatGPT',date:ts&&!isNaN(ts.getTime())?ts.toISOString():'',text,score:null,level:0,replyTo:null,parentId:str(node.parent)||undefined,...(branch&&{branch:true})};
  };
  for(const k of chain){const row=make(k,false);if(row)output.push(row);}
  // If the server response does not correspond to the visibly opened conversation,
  // keep only DOM. In particular do not merge an unrelated workspace or stale tab.
  if(visible.length&&!output.some(row=>visibleById.has(row.id)))return null;
  for(const k of Object.keys(mapping)){if(visited.has(k))continue;const row=make(k,true);if(row)output.push(row);}
  for(const row of visible)if(!output.some(x=>x.id===row.id))output.push(row);
  return output.length?output:null;
}

export const chatgpt:SiteAdapter={
  id:'chatgpt',name:'ChatGPT',kind:'conversation',paged:false,hasComments:false,
  detect:({url,doc})=>!!chatTarget(url)&&(!!doc.querySelector('main')||!!doc.querySelector('[data-conversation-transcript]')),
  pageTitle:({doc})=>doc.title.replace(/\s*[-|·]\s*ChatGPT.*$/i,'').trim()||'ChatGPT',
  async extract(ctx,o,progress):Promise<ParsedDoc>{
    const target=chatTarget(ctx.url);if(!target)throw new Error('Not a ChatGPT conversation');
    const captured=await sweep(ctx,o,progress);
    let items=captured.items,source='DOM';
    // Single read-only same-origin request for the opened conversation. No token lookup,
    // workspace enumeration, account history or interception of authentication headers.
    try{
      const path='/backend-api/'+(target.shared?'share/':'conversation/')+encodeURIComponent(target.id);
      const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),5000);
      try{
        const res=await ctx.fetch(new URL(path,ctx.url).href,{credentials:'same-origin',cache:'no-store',redirect:'error',signal:ctl.signal});
        if(res.ok&&res.headers.get('content-type')?.includes('json')){
          const length=Number(res.headers.get('content-length'));if(length>16*1024*1024)throw new Error('response limit');
          const body=await res.text();
          if(body.length<=16*1024*1024){
            const data=JSON.parse(body);
            const merged=items.length?publicMessageTree(data,items,o.lang):null;
            if(merged){items=merged;source='DOM + current conversation data';}
          }
        }
      }finally{clearTimeout(timer);}
    }catch{/* DOM remains usable */}
    if(!items.length)throw new Error(o.lang==='ru'?'Сообщения не найдены. Откройте переписку и дождитесь её загрузки.':'No messages found. Open a conversation and wait for it to load.');
    const warnings:string[]=[];
    if(source==='DOM')warnings.push(o.lang==='ru'?'Экспорт открытой ветки из DOM; скрытые варианты и незагруженные данные могут отсутствовать.':'DOM export of the open branch; alternate or unloaded content may be missing.');
    if(captured.partial)warnings.push(o.lang==='ru'?'Достигнут лимит обхода длинной переписки; результат может быть неполным.':'Conversation scroll limit reached; export may be incomplete.');
    progress({done:items.length,total:items.length});
    return {id:target.id,site:'chatgpt.com',kind:'conversation',title:chatgpt.pageTitle!(ctx)??'ChatGPT',url:ctx.url.origin+ctx.url.pathname,meta:[['Extraction',source],['Visibility',target.shared?'Shared':'Open conversation']],body:'',items,itemsTitle:o.lang==='ru'?'Сообщения':'Messages',totalItems:null,warnings};
  }
};
