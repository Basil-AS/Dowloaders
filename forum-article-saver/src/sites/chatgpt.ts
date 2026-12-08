import { domToText, type TextOpts } from '../core/html';
import { safeRichHtml } from '../core/rich-html';
import { archiveChatConversation } from './chatgpt-archive';
import { IncompleteChatError, loadCurrentChat } from './chatgpt-api';
import type { Ctx, ExtractOptions, Item, ParsedDoc, SiteAdapter } from '../core/types';

const ROLES = ['user','assistant'] as const;
type Role = typeof ROLES[number];
const role = (v: unknown): v is Role => ROLES.includes(v as Role);
const selector = '[data-message-author-role],li[data-message-role],[data-chatgpt-search-unit-key$=":user"],[data-chatgpt-search-unit-key$=":assistant"]';
const sleep = (ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
export function chatTarget(url: URL): {id:string;shared:boolean}|null {
  if (url.protocol !== 'https:' || !['chatgpt.com', 'chat.openai.com'].includes(url.hostname)) return null;
  // ChatGPT Export (MIT) also supports /share/e/<id>, in addition to
  // standard /share/<id> and GPT-scoped /g/<name>/c/<id>.
  const match = url.pathname.match(/^\/(?:g\/[^/]+\/)?c\/([A-Za-z0-9_-]{8,})\/?$/);
  if (match) return { id: match[1]!, shared: false };
  const shared = url.pathname.match(/^\/share\/(?:e\/)?([A-Za-z0-9_-]{8,})\/?$/);
  return shared ? { id: shared[1]!, shared: true } : null;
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
  const scopes=['main','[role="main"]','[data-conversation-transcript]'];
  const roots=Array.from(new Set(scopes.flatMap(scope=>Array.from(doc.querySelectorAll(selector.split(',').map(s=>scope+' '+s).join(','))))));
  const selected=roots.filter(el=>role(msgRole(el))&&!roots.some(parent=>parent!==el&&parent.contains(el)&&role(msgRole(parent))));
  // A generated image in the newer transcript can be rendered as a bare media unit.
  const media=Array.from(new Set(scopes.flatMap(scope=>Array.from(doc.querySelectorAll(scope+' [data-chatgpt-search-message-ids]:not([data-chatgpt-search-unit-key])'))))).filter(el=>el.querySelector('img')&&!selected.some(parent=>parent.contains(el)));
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
async function sweep(ctx:Ctx,o:ExtractOptions,progress:(p:{done:number;total:number;current?:string})=>void):Promise<{items:Item[];partial:boolean}>{
  const {doc,url}=ctx;
  let first=visibleMessages(doc,url,o);
  for(let i=0;!first.length&&i<8;i++){await sleep(250);first=visibleMessages(doc,url,o);}
  const scrollable=(el:HTMLElement|null)=>!!el&&el.clientHeight>0&&el.scrollHeight>el.clientHeight+10;
  const message=doc.querySelector<HTMLElement>(selector.split(',').map(s=>'main '+s+', [role="main"] '+s+', [data-conversation-transcript] '+s).join(','));
  let root:HTMLElement|null=doc.querySelector<HTMLElement>('[data-app-action-timeline-scroll], [data-swipable-detail-body], main [class*="overflow-y-auto"]');
  if(!scrollable(root)){
    root=null;
    for(let parent=message?.parentElement;parent;parent=parent.parentElement){
      if(scrollable(parent)&&/auto|scroll/.test(doc.defaultView?.getComputedStyle(parent).overflowY??'')){root=parent;break;}
    }
    if(!root&&message&&scrollable(doc.scrollingElement as HTMLElement|null))root=doc.scrollingElement as HTMLElement;
  }
  if(!root||!scrollable(root))return {items:first,partial:false};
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
      progress({done:collected.size,total:0,current:o.lang==='ru'?'Прокрутка: найдено сообщений '+collected.size:'Scrolling: '+collected.size+' messages found'});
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

/** Source-compatible public API used by existing tests and adapters. */
export const publicMessageTree = archiveChatConversation;

export const chatgpt:SiteAdapter={
  id:'chatgpt',name:'ChatGPT',kind:'conversation',paged:false,hasComments:false,
  detect:({url})=>!!chatTarget(url),
  pageTitle:({doc})=>doc.title.replace(/\s*[-|·]\s*ChatGPT.*$/i,'').trim()||'ChatGPT',
  async extract(ctx,o,progress):Promise<ParsedDoc>{
    const target = chatTarget(ctx.url);
    if (!target) throw new Error('Not a ChatGPT conversation');
    const l=(r:string,e:string)=>o.lang==='ru'?r:e;
    progress({done:0,total:0,current:l('Загрузка истории · страница 1','Loading history · page 1')});
    const visible = visibleMessages(ctx.doc,ctx.url,o);
    let source = 'DOM';
    let items: Item[] | null = null;
    // API-first is essential for virtualized conversations: the viewport may
    // contain only the last few messages. Never require ID overlap with DOM.
    try {
      const archive = await loadCurrentChat(ctx,target,(page,total)=>{
        // The API does not expose a total until pagination is complete.
        progress({done:total,total:0,current:l('Загружено записей: ','Records loaded: ')+total+' · '+l('страниц: ','pages: ')+page});
      });
      if (archive) items = publicMessageTree(archive.payload,visible,o.lang,target.shared ? undefined : target.id,(done,total)=>progress({done,total,current:l('Обработка записи сообщения ','Processing message record ')+done+'/'+total}));
      if (items?.length) source = archive?.source==='modern' ? 'ChatGPT API (full history)' : 'Current conversation';
    } catch (e) {
      // If page 2+ failed, the user must never get a silently truncated file.
      if(e instanceof IncompleteChatError)throw e;
      // An unavailable endpoint is still eligible for bounded DOM fallback.
    }
    let partial = false;
    if (!items) {
      progress({done:0,total:0,current:l('Чтение сообщений со страницы','Reading messages from the page')});
      const captured = await sweep(ctx,o,progress);
      items = captured.items;
      partial = captured.partial;
    }
    if (!items.length) throw new Error(o.lang==='ru'
      ? 'Сообщения не найдены. Откройте переписку и дождитесь её загрузки.'
      : 'No messages found. Open a conversation and wait for it to load.');
    progress({done:items.length,total:0,current:l('Подготовка файла · сообщений: ','Preparing file · messages: ')+items.length});

    const warnings: string[] = [];
    if (source === 'DOM') warnings.push(o.lang==='ru'
      ? 'Неполный экспорт: API недоступен. Сохранены только сообщения, которые удалось загрузить на странице.'
      : 'Partial export: API unavailable. Only messages loaded from the page were captured.');
    if (partial) warnings.push(o.lang==='ru'
      ? 'Часть длинного диалога могла остаться вне загруженной области.'
      : 'A long conversation may contain messages outside the loaded viewport.');
    const branches = items.filter(row=>row.branch).length;
    const meta: [string,string][] = [
      ['Источник',source], ['Сообщений',String(items.length-branches)],
      ...(branches ? [['Вариантов ответа',String(branches)] as [string,string]] : []),
    ];
    progress({done:items.length,total:0,current:l('Сообщений обработано: ','Messages processed: ')+items.length});
    return {
      id: target.id, site: 'chatgpt.com', kind: 'conversation',
      title: chatgpt.pageTitle!(ctx) ?? 'ChatGPT',
      url: ctx.url.origin+ctx.url.pathname, meta, body: '', items,
      itemsTitle: o.lang==='ru'?'Сообщения':'Messages', totalItems: items.length,
      warnings,
    };
  }
};
