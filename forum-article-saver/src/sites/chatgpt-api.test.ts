import { describe, expect, it } from 'vitest';
import { Window } from 'happy-dom';
import { IncompleteChatError, loadCurrentChat } from './chatgpt-api';
import { chatgpt } from './chatgpt';
import { DEFAULT_SETTINGS, toExtractOptions } from '../core/settings-model';
import { cleanChatText } from './chatgpt-archive';
import type { Ctx } from '../core/types';

const id='12345678';
const url=new URL('https://chatgpt.com/c/'+id);
const turns=Array.from({length:230},(_,i)=>({
  id:'m'+i,author:{role:i%2?'assistant':'user'},recipient:'all',
  metadata:{},content:{content_type:'text',parts:[
    i%2?'**Answer '+i+'**\n\nconst line='+i+';':'Question '+i,
  ]},
}));
function payload(before:string|null):unknown {
  if(!before)return {
    conversation_id:id,messages:turns.slice(130),
    page_info:{start_cursor:'m130',has_previous_page:true,has_next_page:false},
  };
  if(before==='m130')return {
    conversation_id:id,messages:turns.slice(30,130),
    page_info:{start_cursor:'m30',has_previous_page:true,has_next_page:true},
  };
  if(before==='m30')return {
    conversation_id:id,messages:turns.slice(0,30),
    page_info:{start_cursor:'m0',has_previous_page:false,has_next_page:true},
  };
  throw Error('unexpected before '+before);
}
function context(fetcher:typeof fetch):Ctx {
  const view=new Window({url:url.href});
  view.document.body.innerHTML='<main><div data-message-author-role="assistant" data-message-id="m229">Short preview</div></main>';
  return {
    url,doc:view.document as unknown as Document,fetch:fetcher,
    cache:{ get:()=>undefined,has:()=>false,set:()=>{},delete:()=>{},deletePrefix:()=>{} },
  };
}
function mockApi(extra?:{auth?:boolean;brokenAt?:string;cursorLoop?:boolean}){
  const calls:string[]=[];
  const fetcher:typeof fetch=async(input,init)=>{
    const u=new URL(String(input));
    calls.push(u.pathname+u.search);
    if(u.pathname==='/api/auth/session')
      return new Response(JSON.stringify({accessToken:'transient-token'}),
        {headers:{'content-type':'application/json'}});
    if(u.pathname==='/backend-api/conversations/'+id){
      if(extra?.auth && (init?.headers as Record<string,string>|undefined)?.Authorization!=='Bearer transient-token')
        return new Response('Unauthorized',{status:401});
      const before=u.searchParams.get('before');
      if(extra?.brokenAt===before)return new Response('Error',{status:503});
      const data=payload(before);
      if(extra?.cursorLoop && before==='m130')
        (data as {page_info:{start_cursor:string}}).page_info.start_cursor='m130';
      return new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});
    }
    return new Response('not found',{status:404});
  };
  return {calls,fetcher};
}
const target={id,shared:false};
describe('modern ChatGPT paged API completeness',()=>{
  it('fetches and prepends every page; 100-turn page size is not a conversation limit',async()=>{
    const api=mockApi();
    const progress:number[]=[];
    const data=await loadCurrentChat(context(api.fetcher),target,(_page,n)=>progress.push(n));
    expect(data?.source).toBe('modern');
    expect(data?.pages).toBe(3);
    const messages=(data?.payload as {messages:{id:string}[]}).messages;
    expect(messages).toHaveLength(230);
    expect(messages[0]?.id).toBe('m0');
    expect(messages.at(-1)?.id).toBe('m229');
    expect(progress).toEqual([100,200,230]);
    expect(api.calls).toEqual([
      '/backend-api/conversations/12345678?num_turns=100',
      '/backend-api/conversations/12345678?num_turns=100&before=m130',
      '/backend-api/conversations/12345678?num_turns=100&before=m30',
    ]);
  });
  it('extracts all 230 final visible turns from modern API despite one DOM preview',async()=>{
    const api=mockApi();
    const doc=await chatgpt.extract(context(api.fetcher),
      toExtractOptions({...DEFAULT_SETTINGS,format:'md',lang:'ru'}),()=>{});
    expect(doc.items.filter(x=>!x.branch)).toHaveLength(230);
    expect(doc.items[0]?.text).toBe('Question 0');
    expect(doc.items.at(-1)?.text).toContain('const line=229');
    expect(doc.items.at(-1)?.text).not.toContain('Short preview');
    expect(doc.warnings).toEqual([]);
  });
  it('never writes a successful, silently incomplete archive when page 2 fails',async()=>{
    const api=mockApi({brokenAt:'m130'});
    await expect(loadCurrentChat(context(api.fetcher),target)).rejects.toBeInstanceOf(IncompleteChatError);
    await expect(chatgpt.extract(context(api.fetcher),
      toExtractOptions(DEFAULT_SETTINGS),()=>{})).rejects.toThrow('Файл не создан');
  });
  it('rejects repeated pagination cursors instead of infinite loops or missing the start',async()=>{
    const api=mockApi({cursorLoop:true});
    await expect(loadCurrentChat(context(api.fetcher),target)).rejects.toThrow('курсор');
  });
  it('retries with a token from the current browser session only after a rejected request',async()=>{
    const api=mockApi({auth:true});
    const result=await loadCurrentChat(context(api.fetcher),target);
    expect(result?.pages).toBe(3);
    expect(api.calls.filter(x=>x==='/api/auth/session')).toHaveLength(1);
    expect(JSON.stringify(result?.payload)).not.toContain('transient-token');
  });
  it('substitutes human-readable citation labels and drops opaque citation glyphs',()=>{
    const marker=String.fromCodePoint(0xe200)+'cite'+String.fromCodePoint(0xe202)+'turn0search0'+String.fromCodePoint(0xe201);
    expect(cleanChatText('Reference '+marker,{content_references:[
      {matched_text:marker,alt:'[Source](https://example.com)'}],
    })).toBe('Reference [Source](https://example.com)');
  });
});

it('aborts an oversized decoded continuation before reading the rest and never emits a partial archive',async()=>{
  let pulled=0,cancelled=false,requests=0;
  const chunk=new Uint8Array(1024*1024).fill(32);
  const api=mockApi();
  const ctx=context(async(input,init)=>{
    requests++;
    if(new URL(String(input)).searchParams.has('before'))return new Response(new ReadableStream<Uint8Array>({
      pull(controller){pulled++;if(pulled>30)controller.close();else controller.enqueue(chunk);},
      cancel(){cancelled=true;},
    }),{headers:{'content-length':'1'}});
    return api.fetcher(input,init);
  });
  await expect(loadCurrentChat(ctx,target)).rejects.toThrow('слишком большая');
  expect(cancelled).toBe(true);
  expect(pulled).toBeLessThan(30);
  expect(requests).toBe(2);
});

it('never makes authenticated requests when invoked outside the canonical ChatGPT origins',async()=>{
  let requests=0;
  const ctx=context(async()=>{requests++;return new Response('{}');});
  for(const href of ['https://chatgpt.com:8443/c/12345678','https://chatgpt.com.example.test/c/12345678','https://user:pass@chatgpt.com/c/12345678']){
    ctx.url=new URL(href);
    expect(await loadCurrentChat(ctx,target)).toBeNull();
  }
  expect(requests).toBe(0);
});
