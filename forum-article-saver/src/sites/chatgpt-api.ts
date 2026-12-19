/**
 * Fetch ONLY the currently open ChatGPT conversation.
 *
 * The current API is /backend-api/conversations/:id (plural), returning
 * messages + page_info. Its num_turns=100 limit is a PAGE size, not the
 * total number of turns. Older accounts may still serve the legacy singular
 * /backend-api/conversation/:id mapping tree.
 *
 * The API is private/undocumented and may change. Never export a partial
 * successful page as a complete transcript, and never persist credentials.
 * Background extension requests are intentionally NOT used: the request must
 * originate inside the browser tab with its existing same-site cookies.
 */
import { checkChat } from './chat-scroll';
import { ChatResponseLimitError,discardChatResponse,readChatText } from './chat-response';
import {conversationProviders,isConversationUrl} from './conversation-catalog';
import type { Ctx } from '../core/types';

type ObjectValue = Record<string, unknown>;
const obj = (x: unknown): ObjectValue =>
  x && typeof x === 'object' && !Array.isArray(x) ? x as ObjectValue : {};
const str = (x: unknown) => typeof x === 'string' ? x : '';
export class IncompleteChatError extends Error {
  constructor(detail: string) {
    super('ChatGPT: история загружена не полностью ('+detail+'). Файл не создан.');
    this.name='IncompleteChatError';
  }
}
export type ChatLoad = { payload: unknown; source: 'modern'|'legacy'; pages: number };
const MAX_PAGE_BYTES=16*1024*1024;
const MAX_TOTAL_BYTES=64*1024*1024;
const MAX_SESSION_BYTES=256*1024;
const MAX_PAGES=250;
const PAGE_SIZE=100;

export async function loadCurrentChat(
  ctx: Ctx, target: {id:string;shared:boolean},
  onProgress?: (page:number, messages:number)=>void,
): Promise<ChatLoad|null> {
  const base = ctx.url;
  if(!isConversationUrl(base,conversationProviders.chatgpt.origins))return null;
  const bearer = { value: '' };
  const accountId = { value: '' };
  let checkedSession=false;
  async function sessionHeaders(): Promise<Record<string,string>> {
    if (checkedSession) return bearer.value ? { Authorization:'Bearer '+bearer.value,
      ...(accountId.value && { 'ChatGPT-Account-ID': accountId.value }) } : {};
    checkedSession=true;
    try {
      const sessionUrl=new URL('/api/auth/session',base).href;
      checkChat(ctx);
      const ctl=new AbortController();
      const timer=setTimeout(()=>ctl.abort(),5000);
      try {
        const signal=ctx.signal?AbortSignal.any([ctx.signal,ctl.signal]):ctl.signal;
        const response=await ctx.fetch(sessionUrl,{
          credentials:'include',cache:'no-store',redirect:'error',signal,
        });
        if(!response.ok){discardChatResponse(response);return {};}
        const {text}=await readChatText(response,MAX_SESSION_BYTES,signal);
        checkChat(ctx);
        const data=obj(JSON.parse(text));
        const token=str(data.accessToken);
        if(token.length>0&&token.length<=8192)bearer.value=token;
        const account=str(obj(data.account).id ?? obj(data.activeAccount).id ?? data.accountId);
        if(account.length && account.length<200) accountId.value=account;
      } finally {clearTimeout(timer);}
    }catch{checkChat(ctx);/* no session; direct page credentials can still work */}
    return bearer.value ? { Authorization:'Bearer '+bearer.value,
      ...(accountId.value && { 'ChatGPT-Account-ID': accountId.value }) } : {};
  }
  async function request(url:URL,limit=MAX_PAGE_BYTES):Promise<{status:number;payload:unknown;bytes:number}|null>{
    async function read(headers:Record<string,string>){
      checkChat(ctx);
      const timeout=AbortSignal.timeout(20000),signal=ctx.signal?AbortSignal.any([ctx.signal,timeout]):timeout;
      const response=await ctx.fetch(url.href,{credentials:'include',cache:'no-store',redirect:'error',headers,signal});
      return {response,signal};
    }
    let result:Awaited<ReturnType<typeof read>>;
    try{
      result=await read(checkedSession?await sessionHeaders():{});
      if((result.response.status===401||result.response.status===403)&&!target.shared){
        discardChatResponse(result.response);
        const headers=await sessionHeaders();
        if(Object.keys(headers).length){
          result=await read(headers);
          if((result.response.status===403||result.response.status===404)&&headers['ChatGPT-Account-ID']){
            discardChatResponse(result.response);
            result=await read({Authorization:headers.Authorization!});
          }
        }
      }
    }catch{checkChat(ctx);return null;}
    const {response,signal}=result;
    if(!response.ok){discardChatResponse(response);return {status:response.status,payload:null,bytes:0};}
    let body:Awaited<ReturnType<typeof readChatText>>;
    try{body=await readChatText(response,limit,signal);}
    catch(error){
      checkChat(ctx);
      throw new IncompleteChatError(error instanceof ChatResponseLimitError?'страница ответа слишком большая':'чтение страницы прервано');
    }
    checkChat(ctx);
    try{return {status:200,payload:JSON.parse(body.text) as unknown,bytes:body.bytes};}
    catch{return {status:200,payload:null,bytes:body.bytes};}
  }

  if(!target.shared){
    const url=new URL('/backend-api/conversations/'+encodeURIComponent(target.id),base);
    url.searchParams.set('num_turns',String(PAGE_SIZE));
    const first=await request(url);
    if(first?.status===429)throw new IncompleteChatError('лимит запросов ChatGPT, повторите позже');
    function unwrap(value:unknown){
      const top=obj(value);
      return obj(top.conversation??top.data??value);
    }
    const start=unwrap(first?.payload);
    if(first?.status===200&&start.mapping&&(start.current_node??start.currentNode??start.current_node_id)){
      const actual=str(start.conversation_id??start.id);
      if(actual&&actual!==target.id)throw new IncompleteChatError('неверный идентификатор переписки');
      return {payload:start,source:'legacy',pages:1};
    }
    const firstMessages=Array.isArray(start.messages) ? start.messages : null;
    if(first?.status===200 && firstMessages){
      const actual=str(start.conversation_id??start.id);
      if(actual && actual!==target.id)throw new IncompleteChatError('неверный идентификатор переписки');
      const pages:unknown[][]=[firstMessages];
      const messageId=(entry:unknown)=>str(obj(obj(entry).message).id??obj(entry).id);
      const known=new Set(firstMessages.map(messageId).filter(Boolean));
      let totalBytes=first.bytes;
      const initial=obj(start.page_info??start.pageInfo);
      let count=1, loaded=firstMessages.length;
      onProgress?.(count,loaded);
      // Navigate outward from the original page. An older page points back
      // towards the first one, so its next cursor must never seed the tail.
      for(const direction of ['before','after'] as const){
        const older=direction==='before';
        const cursors=new Set<string>();
        let page=initial;
        for(;;){
          const more=older?page.has_previous_page??page.hasPreviousPage:page.has_next_page??page.hasNextPage;
          if(more===false || (more===undefined&&!older&&page===initial))break;
          if(more!==true)throw new IncompleteChatError('API не подтвердил последнюю страницу');
          if(count>=MAX_PAGES)throw new IncompleteChatError('достигнут предел страниц API');
          const cursor=str(older?page.start_cursor??page.startCursor:page.end_cursor??page.endCursor);
          if(!cursor || cursors.has(cursor))throw new IncompleteChatError('отсутствует или повторяется курсор продолжения');
          cursors.add(cursor);
          const endpoint=new URL(url);
          endpoint.searchParams.set(direction,cursor);
          const remaining=MAX_TOTAL_BYTES-totalBytes;
          if(remaining<=0)throw new IncompleteChatError('превышен безопасный размер экспорта');
          const next=await request(endpoint,Math.min(MAX_PAGE_BYTES,remaining));
          checkChat(ctx);
          const data=unwrap(next?.payload);
          const chunk=Array.isArray(data.messages)?data.messages:null;
          if(next?.status!==200 || !chunk?.length)
            throw new IncompleteChatError('API прервал постраничную загрузку');
          const pageId=str(data.conversation_id??data.id);
          if(pageId && pageId!==target.id)throw new IncompleteChatError('ответ относится к другой переписке');
          totalBytes+=next.bytes;
          if(totalBytes>MAX_TOTAL_BYTES)throw new IncompleteChatError('превышен безопасный размер экспорта');
          const keys=chunk.map(messageId);
          if(keys.every(id=>id&&known.has(id)))throw new IncompleteChatError('повтор страницы');
          for(const id of keys)if(id)known.add(id);
          if(older)pages.unshift(chunk);else pages.push(chunk);
          page=obj(data.page_info??data.pageInfo);
          loaded+=chunk.length;
          count++;
          onProgress?.(count,loaded);
        }
      }
      // Dedupe boundary messages, preserving the chronological ordering.
      const ids=new Set<string>();
      const messages:unknown[]=[];
      for(const chunk of pages)for(const value of chunk){
        const v=obj(value);
        const id=messageId(v);
        if(id&&ids.has(id))continue;
        if(id)ids.add(id);
        messages.push(value);
      }
      if(typeof start.total_messages==='number'&&start.total_messages>messages.length)
        throw new IncompleteChatError('получено меньше записей, чем указано в истории');
      return { payload:{...start,messages,page_info:{...initial,has_previous_page:false,has_next_page:false}},
        source:'modern',pages:count };
    }
  }

  // Legacy mapping (and public /share links) may still work.
  const path='/backend-api/'+(target.shared?'share/':'conversation/')+encodeURIComponent(target.id);
  const old=await request(new URL(path,base));
  const data=obj(old?.payload);
  const unwrapped=obj(data.conversation??data);
  if(old?.status===200 && unwrapped.mapping && (unwrapped.current_node??unwrapped.currentNode??unwrapped.current_node_id)){
    const id=str(unwrapped.conversation_id??unwrapped.id);
    if(id&&id!==target.id&&!target.shared)throw new IncompleteChatError('неверный идентификатор переписки');
    return {payload:old.payload,source:'legacy',pages:1};
  }
  return null;
}
