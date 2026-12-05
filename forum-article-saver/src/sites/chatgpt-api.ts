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
const MAX_PAGES=250;
const PAGE_SIZE=100;

export async function loadCurrentChat(
  ctx: Ctx, target: {id:string;shared:boolean},
  onProgress?: (page:number, messages:number)=>void,
): Promise<ChatLoad|null> {
  const base = ctx.url;
  const bearer = { value: '' };
  const accountId = { value: '' };
  let checkedSession=false;
  async function sessionHeaders(): Promise<Record<string,string>> {
    if (checkedSession) return bearer.value ? { Authorization:'Bearer '+bearer.value,
      ...(accountId.value && { 'ChatGPT-Account-ID': accountId.value }) } : {};
    checkedSession=true;
    try {
      const sessionUrl=new URL('/api/auth/session',base).href;
      const ctl=new AbortController();
      const timer=setTimeout(()=>ctl.abort(),5000);
      try {
        const response=await ctx.fetch(sessionUrl,{
          credentials:'include',cache:'no-store',redirect:'error',signal:ctl.signal,
        });
        if(!response.ok) return {};
        const data=obj(await response.json());
        const token=str(data.accessToken);
        if(token.length>0&&token.length<=8192)bearer.value=token;
        const account=str(obj(data.account).id ?? obj(data.activeAccount).id ?? data.accountId);
        if(account.length && account.length<200) accountId.value=account;
      } finally {clearTimeout(timer);}
    }catch{ /* no session; direct page credentials can still work */ }
    return bearer.value ? { Authorization:'Bearer '+bearer.value,
      ...(accountId.value && { 'ChatGPT-Account-ID': accountId.value }) } : {};
  }
  async function request(url: URL, auth=true):Promise<{status:number;payload:unknown}|null> {
    async function read(headers:Record<string,string>) {
      const ctl=new AbortController();
      const timer=setTimeout(()=>ctl.abort(),12000);
      try {
        return await ctx.fetch(url.href,{
          credentials:'include',cache:'no-store',redirect:'error',signal:ctl.signal,headers,
        });
      } finally{clearTimeout(timer);}
    }
    let response:Response;
    try {
      response=await read({});
      if(auth && (response.status===401||response.status===403) && !target.shared){
        const headers=await sessionHeaders();
        if(Object.keys(headers).length) {
          response=await read(headers);
          if((response.status===403||response.status===404)&&headers['ChatGPT-Account-ID'])
            response=await read({Authorization:headers.Authorization!});
        }
      }
    }catch {return null;}
    if(!response.ok)return {status:response.status,payload:null};
    const declared=Number(response.headers.get('content-length')??0);
    if(declared>MAX_PAGE_BYTES) throw new IncompleteChatError('страница ответа слишком большая');
    const text=await response.text();
    if(text.length>MAX_PAGE_BYTES)throw new IncompleteChatError('страница ответа слишком большая');
    try{return {status:200,payload:JSON.parse(text) as unknown};}
    catch{return {status:200,payload:null};}
  }

  if(!target.shared){
    const url=new URL('/backend-api/conversations/'+encodeURIComponent(target.id),base);
    url.searchParams.set('num_turns',String(PAGE_SIZE));
    const first=await request(url);
    if(first?.status===429)throw new IncompleteChatError('лимит запросов ChatGPT, повторите позже');
    const start=obj(first?.payload);
    const firstMessages=Array.isArray(start.messages) ? start.messages : null;
    if(first?.status===200 && firstMessages){
      const actual=str(start.conversation_id??start.id);
      if(actual && actual!==target.id)throw new IncompleteChatError('неверный идентификатор переписки');
      const pages:unknown[][]=[firstMessages];
      const cursors=new Set<string>();
      let totalBytes=JSON.stringify(firstMessages).length;
      let page=obj(start.page_info);
      let count=1;
      onProgress?.(count,firstMessages.length);
      while(page.has_previous_page===true){
        if(count>=MAX_PAGES)throw new IncompleteChatError('достигнут предел страниц API');
        const cursor=str(page.start_cursor);
        if(!cursor || cursors.has(cursor))throw new IncompleteChatError('отсутствует курсор продолжения');
        cursors.add(cursor);
        url.searchParams.set('before',cursor);
        const next=await request(url);
        const nextObj=obj(next?.payload);
        const chunk=Array.isArray(nextObj.messages) ? nextObj.messages : null;
        if(!next || next.status!==200 || !chunk?.length)
          throw new IncompleteChatError('API прервал постраничную загрузку');
        const pageId=str(nextObj.conversation_id??nextObj.id);
        if(pageId && pageId!==target.id)throw new IncompleteChatError('ответ относится к другой переписке');
        totalBytes+=JSON.stringify(chunk).length;
        if(totalBytes>MAX_TOTAL_BYTES)throw new IncompleteChatError('превышен безопасный размер экспорта');
        pages.unshift(chunk);
        page=obj(nextObj.page_info);
        if(!('has_previous_page' in page))throw new IncompleteChatError('API не подтвердил последнюю страницу');
        count++;
        onProgress?.(count,pages.reduce((n,chunk)=>n+chunk.length,0));
      }
      if(!('has_previous_page' in page) && firstMessages.length>=PAGE_SIZE)
        throw new IncompleteChatError('нет сведений о продолжении истории');
      // Dedupe boundary messages, preserving the chronological ordering.
      const ids=new Set<string>();
      const messages:unknown[]=[];
      for(const chunk of pages)for(const value of chunk){
        const v=obj(value);
        const id=str(v.id??obj(v.message).id);
        if(id&&ids.has(id))continue;
        if(id)ids.add(id);
        messages.push(value);
      }
      return { payload:{...start,messages,page_info:{...page,has_previous_page:false,has_next_page:false}},
        source:'modern',pages:count };
    }
  }

  // Legacy mapping (and public /share links) may still work.
  const path='/backend-api/'+(target.shared?'share/':'conversation/')+encodeURIComponent(target.id);
  const old=await request(new URL(path,base));
  const data=obj(old?.payload);
  const unwrapped=obj(data.conversation??data);
  if(old?.status===200 && unwrapped.mapping && unwrapped.current_node){
    const id=str(unwrapped.conversation_id??unwrapped.id);
    if(id&&id!==target.id&&!target.shared)throw new IncompleteChatError('неверный идентификатор переписки');
    return {payload:old.payload,source:'legacy',pages:1};
  }
  return null;
}
