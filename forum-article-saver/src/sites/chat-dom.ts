import { domToText, type TextOpts } from '../core/html';
import { safeRichHtml } from '../core/rich-html';
import type { Ctx, ExtractOptions, Item, SiteAdapter } from '../core/types';
import { checkChat, sweepChat } from './chat-scroll';
import {isConversationUrl} from './conversation-catalog';

interface ChatSite {
  id:string;
  name:string;
  origins:readonly string[];
  path:RegExp;
  user:string;
  assistant:string;
  omit:string;
  scope?:string;
  messageKey?:(el:Element)=>string|undefined;
  archive?:(ctx:Ctx,id:string,ru:boolean)=>Promise<Item[]|null>;
}

const hidden='aside,nav,[hidden],[aria-hidden="true"],[inert],[role="dialog"]';
function accepts(site:ChatSite,selector:string,el:Element){
  return !el.closest(hidden+','+site.omit)&&!el.parentElement?.closest(selector)&&(!site.scope||!!el.closest(site.scope));
}
function readRows(site:ChatSite,ctx:Ctx,o:ExtractOptions,selector:string):Item[]{
  const rows:Item[]=[];
  const opts:Partial<TextOpts>={mode:o.format==='txt'?'text':'md',links:o.links,images:o.images,
    attachments:o.attachments,collectResource:o.collectResource,preserveWhitespace:true};
  for(const el of ctx.doc.querySelectorAll(selector)){
    if(!accepts(site,selector,el))continue;
    const user=el.matches(site.user);
    const role=user?'user':'assistant';
    const clone=el.cloneNode(true) as Element;
    clone.querySelectorAll(hidden+',button,script,style,svg,[role="button"],.sr-only,'+site.omit).forEach(n=>n.remove());
    const text=domToText(clone,opts);
    if(!text.trim())continue;
    const wrapper=el.closest('[data-message-id],[data-turn-key],[data-testid="transcript-row"],.conversation-container');
    const key=site.messageKey?.(el)||el.getAttribute('data-message-id')||el.id||wrapper?.getAttribute('data-message-id')||
      wrapper?.getAttribute('data-turn-key')||wrapper?.getAttribute('data-index')||wrapper?.id;
    const id=key?role+'-'+key:'dom-'+rows.length;
    rows.push({id,role,author:user?(o.lang==='ru'?'Пользователь':'User'):site.name,
      parentId:rows.at(-1)?.id,date:el.querySelector('time')?.getAttribute('datetime')??'',
      text,score:null,level:0,replyTo:null,...(o.format==='html'&&{html:safeRichHtml(clone,opts,ctx.url)})});
  }
  return rows;
}

export function conversationSite(site:ChatSite):SiteAdapter {
  const target=(url:URL)=>isConversationUrl(url,site.origins)&&url.pathname.match(site.path)?.[1];
  const selector=site.user+','+site.assistant;
  const title=({doc}:Ctx)=>doc.title.replace(new RegExp('\\s*[-|·]\\s*(Google )?'+site.name+'$','i'),'').trim()||site.name;
  return {
    id:site.id,name:site.name,kind:'conversation',paged:false,hasComments:false,
    owns:({url})=>site.origins.includes(url.origin),
    detect:({url})=>!!target(url),pageTitle:title,
    async extract(ctx,o,progress){
      const id=target(ctx.url);
      if(!id)throw Error('Unsupported conversation URL');
      const ru=o.lang==='ru';
      checkChat(ctx);
      progress({done:0,total:0,current:ru?'Чтение переписки':'Reading conversation'});
      const read=()=>readRows(site,ctx,o,selector);
      let items=await site.archive?.(ctx,id,ru).catch(()=>null);
      checkChat(ctx);
      const warnings:string[]=[];
      let source=site.name+' API';
      if(!items?.length||items.length<read().length){
        source='DOM';
        const result=await sweepChat(ctx,selector,read,progress,ru,el=>accepts(site,selector,el));
        items=result.items;
        warnings.push(result.partial
          ?(ru?'Возможны пропуски между загруженными сообщениями.':'Loaded messages may contain gaps.')
          :(ru?'Сохранены сообщения со страницы. Полноту истории проверить нельзя.':'Only page messages captured. History completeness is unverified.'));
      }
      checkChat(ctx);
      if(!items.length)throw Error(ru?'Сообщения не найдены. Дождитесь загрузки чата.':'No messages found. Wait for the chat to load.');
      progress({done:items.length,total:source==='DOM'?0:items.length});
      return {id,site:ctx.url.hostname,title:title(ctx),kind:'conversation',body:'',items,
        url:ctx.url.origin+ctx.url.pathname,warnings,totalItems:source==='DOM'?null:items.length,itemsTitle:ru?'Сообщения':'Messages',
        meta:[[ru?'Источник':'Source',source],[ru?'Сообщений':'Messages',String(items.length)]]};
    },
  };
}
