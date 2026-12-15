import { aistudio } from './aistudio';
import { describe,expect,it,vi } from 'vitest';
import { Window } from 'happy-dom';
import { DEFAULT_SETTINGS,toExtractOptions } from '../core/settings-model';
import type { Ctx, Item } from '../core/types';
import { chatgpt,visibleMessages } from './chatgpt';
import { loadCurrentChat,IncompleteChatError } from './chatgpt-api';
import { claude,claudeBranch } from './claude';
import { gemini } from './gemini';
import { sweepChat,transcript } from './chat-scroll';

const opts=toExtractOptions({...DEFAULT_SETTINGS,lang:'en',format:'html'});
const target={id:'12345678',shared:false};
function context(url:string,html='',fetcher:typeof fetch=vi.fn()):Ctx{
  const doc=new Window({url}).document as unknown as Document;
  doc.body.innerHTML=html;
  return {url:new URL(url),doc,fetch:fetcher,
    cache:{get:()=>undefined,has:()=>false,set:()=>{},delete:()=>{},deletePrefix:()=>{}}};
}
const gpt='https://chatgpt.com/c/12345678';
const turn=(id:number)=>({id:String(id),author:{role:'assistant'},
  content:{parts:[{type:'output_text',text:'Answer number '+id+'!'}]}});
const row=(id:number):Item=>({id:String(id),text:'same',role:'assistant',author:'AI',score:null,date:'',level:0,replyTo:null});

describe('Chat history',()=>{
  it.each(['https://aistudio.google.com/apikey','https://aistudio.google.com/apps/abc',
    'https://aistudio.google.com.example.org/prompts/example','http://aistudio.google.com/prompts/example'])(
    'does not activate Studio for %s',url=>expect(aistudio.detect(context(url))).toBe(false));
  it.each(['txt','md','json','html'] as const)('exports only Studio chat turns in %s',async format=>{
    const ctx=context('https://aistudio.google.com/prompts/new_chat?test=hidden',
      '<ms-system-instructions><div data-turn-role="User">hidden</div></ms-system-instructions>'+
      '<ms-chat-turn data-turn-role="User">Question<button>hidden</button></ms-chat-turn>'+
      '<ms-chat-turn data-turn-role="Model"><ms-thought-chunk>hidden</ms-thought-chunk>Answer</ms-chat-turn>'+
      '<textarea>hidden</textarea>');
    const result=await aistudio.extract(ctx,{...opts,format},()=>{});
    expect(result.items.map(m=>m.role)).toEqual(['user','assistant']);
    expect(result.items.map(m=>m.text)).toEqual(['Question','Answer']);
    expect(JSON.stringify(result)).not.toContain('hidden');
    expect(ctx.fetch).not.toHaveBeenCalled();
  });
  it('walks outwards from a middle page and keeps the last characters even in HTML',async()=>{
    const ctx=context(gpt,'<main><section data-turn="assistant" data-turn-id="2">Answer number 2</section></main>',async input=>{
      const q=new URL(String(input)).searchParams;
      const older=q.get('before')==='left', newer=q.get('after')==='right';
      return Response.json({data:{conversation_id:target.id,
        messages:(older?[0,1]:newer?[2,3]:[1,2]).map(turn),
        page_info:{has_previous_page:!older,has_next_page:!newer,start_cursor:'left',end_cursor:'right'}}});
    });
    expect(visibleMessages(ctx.doc,ctx.url,opts)[0]?.id).toBe('2');
    const doc=await chatgpt.extract(ctx,opts,()=>{});
    expect(doc.items.map(m=>m.id)).toEqual(['0','1','2','3']);
    expect(doc.items[2]?.text).toBe('Answer number 2!');
    expect(doc.items[2]?.html).toBeUndefined();
  });
  it.each(['missing','duplicate','other','unconfirmed'])('rejects %s continuation',async scenario=>{
    const ctx=context(gpt,'',async input=>{
      const first=!new URL(String(input)).searchParams.has('after');
      return Response.json({id:!first&&scenario==='other'?'87654321':target.id,
        messages:[turn(first||scenario==='duplicate'?1:2)],
        page_info:{has_previous_page:false,has_next_page:!first&&scenario==='unconfirmed'?undefined:first,
          end_cursor:scenario==='missing'?undefined:'more'}});
    });
    await expect(loadCurrentChat(ctx,target)).rejects.toBeInstanceOf(IncompleteChatError);
  });
  it('accepts a legacy tree at the plural endpoint and checks declared counts',async()=>{
    const tree={current_node:'node',mapping:{node:{message:turn(1)}}};
    const ctx=context(gpt,'',async()=>Response.json(tree));
    expect((await chatgpt.extract(ctx,opts,()=>{})).items[0]?.text).toBe('Answer number 1!');
    ctx.fetch=async()=>Response.json({messages:[turn(1)],total_messages:5,page_info:{has_previous_page:false}});
    await expect(loadCurrentChat(ctx,target)).rejects.toBeInstanceOf(IncompleteChatError);
  });
  it('keeps repeated prompts across overlapping windows without stable IDs',()=>{
    const t=transcript();
    const rows=(...texts:string[])=>texts.map((text,i)=>({...row(i),text,id:'dom-'+i}));
    t.merge(rows('a','b','a'),false);
    t.merge(rows('x','a','b'),true);
    t.merge(rows('b','a','y'),false);
    expect(t.rows.map(m=>m.text)).toEqual(['x','a','b','a','y']);
    expect(new Set(t.rows.map(m=>m.id)).size).toBe(5);
  });
  it('captures every virtual row from the middle and restores scroll position',async()=>{
    const ctx=context(gpt,'<main data-scroll-root><p>visible</p></main>');
    const root=ctx.doc.querySelector('main')!;
    Object.defineProperties(root,{clientHeight:{value:100},scrollHeight:{value:1100}});
    let top=500;
    Object.defineProperty(root,'scrollTop',{get:()=>top,set:(n:number)=>{
      top=n;
      root.querySelector('p')!.textContent=String(n);
    }});
    vi.useFakeTimers();
    try{
      const task=sweepChat(ctx,'p',()=>Array.from({length:5},(_,i)=>row(Math.floor(root.scrollTop/25)+i)),()=>{},false);
      await vi.advanceTimersByTimeAsync(15000);
      const result=await task;
      expect(result.partial).toBe(false);
      expect(result.items.map(m=>m.id)).toEqual(Array.from({length:45},(_,i)=>String(i)));
      expect(root.scrollTop).toBe(500);
    }finally{vi.useRealTimers();}
  });
  it('only reads the selected Claude branch and discards non-text blocks',async()=>{
    const data={uuid:'abc',current_leaf_message_uuid:'b',chat_messages:[
      {uuid:'b',sender:'assistant',parent_message_uuid:'a',content:[{type:'thinking',text:'hidden'},{type:'text',text:'answer'}]},
      {uuid:'a',sender:'human',text:'question'},
      {uuid:'c',sender:'assistant',parent_message_uuid:'a',text:'other'}]};
    const fetcher=vi.fn(async()=>Response.json(data));
    const ctx=context('https://claude.ai/chat/abc','',fetcher);
    const path='/api/organizations/abc/chat_conversations/abc';
    Object.defineProperty(ctx.doc.defaultView!.performance,'getEntriesByType',{value:()=>[
      {name:'https://claude.ai'+path+'?ignore=1'},{name:'https://example.org'+path},{name:'https://claude.ai'+path+'d'}]});
    const result=await claude.extract(ctx,opts,()=>{});
    expect(fetcher).toHaveBeenCalledWith('https://claude.ai'+path+'?tree=True&rendering_mode=messages',expect.anything());
    expect(result.items.map(m=>m.text)).toEqual(['question','answer']);
    data.chat_messages[0]!.parent_message_uuid='b';
    expect(claudeBranch(data,'abc',false)).toBeNull();
  });
  it.each([
    [claude,'https://claude.ai/share/abc','<div data-testid="user-message">question</div><div class="font-claude-response"><div data-testid="thinking">hidden</div>answer</div>'],
    [aistudio,'https://aistudio.google.com/u/2/prompts/example','<ms-chat-turn><div data-turn-role="User"><div class="user-prompt-container">question</div></div></ms-chat-turn><ms-chat-turn><div class="chat-turn-container model"><ms-thought-chunk>hidden</ms-thought-chunk><div class="model-prompt-container">answer</div></div></ms-chat-turn>'],
    [gemini,'https://gemini.google.com/u/2/app/abc','<user-query><span class="query-text">question</span></user-query><model-response><model-thoughts>hidden</model-thoughts><message-content class="model-response-text">answer</message-content></model-response>'],
  ] as const)('extracts public $0.name DOM once',async(site,url,html)=>{
    const ctx=context(url,'<aside>'+html+'</aside><main>'+html+'</main>');
    expect(site.detect(ctx)).toBe(true);
    expect(site.detect(context('https://example.org/chat/abc'))).toBe(false);
    const result=await site.extract(ctx,opts,()=>{});
    expect(ctx.fetch).not.toHaveBeenCalled();
    expect(result.items.map(m=>m.text)).toEqual(['question','answer']);
    expect(result.warnings.length).toBe(1);
    expect(JSON.stringify(result)).not.toContain('hidden');
  });
});
