import { describe,it,expect } from 'vitest';
import { Window } from 'happy-dom';
import { chatTarget,publicMessageTree,visibleMessages,chatgpt } from './chatgpt';
import { linearizeCurrent, messageContent, isPublicTurn } from './chatgpt-archive';
import { DEFAULT_SETTINGS,toExtractOptions } from '../core/settings-model';
import { archiveZip,crc32,resourceRegistry,resolveResources } from '../core/resources';
import { formatDoc } from '../core/format';
import type { ParsedDoc } from '../core/types';

const url=new URL('https://chatgpt.com/c/12345678');
const opts=toExtractOptions({...DEFAULT_SETTINGS,format:'md',lang:'en'});
function doc(html:string){const d=new Window().document as unknown as Document;d.body.innerHTML=html;return d;}
describe('ChatGPT',()=>{
 it('reads mobile transcript containers without a main tag, deduplicating nested scopes',()=>{
  const d=doc('<div role="main"><section data-conversation-transcript><div data-message-author-role="user" data-message-id="m1">Question</div><div data-message-author-role="assistant" data-message-id="m2">Answer</div></section></div><aside><div data-message-author-role="user">Unrelated</div></aside>');
  expect(visibleMessages(d,url,opts).map(m=>m.id)).toEqual(['m1','m2']);
 });
 it('recognizes chat and share paths only',()=>{
  expect(chatTarget(url)?.id).toBe('12345678');
  expect(chatTarget(new URL('https://chatgpt.com/share/12345678'))?.shared).toBe(true);
  expect(chatTarget(new URL('https://chatgpt.com/share/e/12345678'))?.id).toBe('12345678');
  expect(chatTarget(new URL('https://chatgpt.com/g/g-example/c/12345678'))?.id).toBe('12345678');
  expect(chatTarget(new URL('https://chatgpt.com.evil/c/12345678'))).toBeNull();
  expect(chatTarget(new URL('https://chatgpt.com/'))).toBeNull();
  expect(chatTarget(new URL('https://chatgpt.com:8443/c/12345678'))).toBeNull();
  expect(chatTarget(new URL('https://user:pass@chatgpt.com/c/12345678'))).toBeNull();
 });
 it('handles modern, legacy and public transcript roles and rich markdown',()=>{
  const d=doc('<main><div data-chatgpt-search-unit-key="turn:0:user" data-chatgpt-search-message-ids="u"><div data-user-message-bubble>Hi\n  indented</div></div><div data-message-author-role="assistant" data-message-id="a"><p><b>Yes</b></p><pre><code class="language-python">if True:\n    print(1)</code></pre><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table><span class="katex"><math><annotation encoding="application/x-tex">x^2</annotation></math></span><a href="https://example.com/">Source</a><button>Copy</button><div hidden>private</div></div><li data-message-role="user" id="u2"><button data-user-message-bubble>Again</button></li></main>');
  const rows=visibleMessages(d,url,opts);
  expect(rows.map(r=>r.id)).toEqual(['u','a','u2']);
  expect(rows[0]!.text).toContain('  indented');
  expect(rows[1]!.text).toContain('    print(1)');
  expect(rows[1]!.text).toContain('| --- | --- |');
  expect(rows[1]!.text).toContain('$x^2$');
  expect(rows[1]!.text).toContain('[Source](https://example.com/)');
  expect(rows[1]!.text).not.toMatch(/Copy|private/);
  expect(rows[2]!.text).toBe('Again');
 });
 it('rejects private/tool content and includes only explicit final branches',()=>{
  const n=(id:string,parent:string|null,r:string,channel:string,text:string)=>({id,parent,message:{id,author:{role:r},channel,recipient:'all',content:{content_type:'text',parts:[text]}}});
  const visible=visibleMessages(doc('<main><div data-message-author-role="user" data-message-id="u">Hi</div></main>'),url,opts);
  const rows=publicMessageTree({current_node:'a',mapping:{u:n('u',null,'user','final','Hi'),h:n('h','u','assistant','analysis','SECRET'),a:n('a','h','assistant','final','Hello'),b:n('b','u','assistant','final','Alternative'),t:n('t','u','tool','final','TOOL')}},visible,'en')!;
  expect(rows.map(r=>r.id)).toEqual(['u','a','b']);
  expect(rows[2]!.branch).toBe(true);
  expect(JSON.stringify(rows)).not.toMatch(/SECRET|TOOL/);
 });
 it('safe HTML does not copy active content',()=>{
  const d=doc('<main><div data-message-author-role="assistant"><p onclick="evil()">Text<script>evil()</script></p><a href="javascript:evil()">bad</a><img src="https://example.com/a.png" onerror="evil()"></div></main>');
  const row=visibleMessages(d,url,{...opts,format:'html',images:'url'})[0]!;
  expect(row.html).toContain('<p>Text</p>');expect(row.html).not.toMatch(/evil|<script|onerror/);
 });
});
describe('Shared resources',()=>{
 it('deduplicates downloads and produces local paths and a ZIP with CRC',async()=>{
  const registry=resourceRegistry(url);
  const a=registry.collect('https://chatgpt.com/a.png?secret=x','a.png','image'),b=registry.collect('https://chatgpt.com/b.png','b.png','image');
  expect(registry.collect('https://chatgpt.com/a.png?secret=x','a.png','image')).toBe(a);
  const d:ParsedDoc={id:'x',site:'chatgpt.com',kind:'conversation',title:'x',url:url.href,meta:[],body:a+' '+b,items:[],totalItems:null,warnings:[]};
  const fake:typeof fetch=async()=>new Response(new Uint8Array([1,2,3]),{headers:{'content-type':'image/png'}});
  const r=await resolveResources(d,registry,url,fake,true);
  expect(r.entries).toHaveLength(1);
  expect(r.doc.body).toBe('resources/1-a.png resources/1-a.png');
  expect(JSON.stringify(r.doc)).not.toContain('secret');
  expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  const zip=new DataView(await archiveZip(r.entries).arrayBuffer());expect(zip.getUint32(0,true)).toBe(0x04034b50);expect(zip.getUint32(zip.byteLength-22,true)).toBe(0x06054b50);
  expect(formatDoc(r.doc,{...opts,format:'json'})).toContain('"resources"');
 });
 it('no network for clipboard and unsafe URLs are refused',async()=>{
  const registry=resourceRegistry(url);
  expect(registry.collect('javascript:alert(1)','x','attachment')).toBe('');
  const ref=registry.collect('https://example.com/a.png','a','image');
  const d:ParsedDoc={id:'x',site:'x',kind:'article',title:'x',url:url.href,meta:[],body:ref,items:[],totalItems:null,warnings:[]};
  const result=await resolveResources(d,registry,url,async()=>{throw new Error('should not fetch');},false);
  expect(result.entries).toEqual([]);expect(result.doc.body).toBe('https://example.com/a.png');
 });
});

describe('complete ChatGPT current-branch archive',()=>{
  const make = (id: string, parent: string | null, role: string, channel: string | undefined, parts: unknown[]) => ({
    id, parent,
    message: { id, author:{role}, ...(channel && {channel}), recipient:'all',
      create_time:1700000000, content:{ content_type:'multimodal_text', parts } },
  });
  const conversation = (count=80) => {
    const mapping: Record<string,unknown> = {};
    let previous: string | null = null;
    for(let i=0;i<count;i++){
      const id='id-'+i;
      mapping[id]=make(id,previous,i%2===0?'user':'assistant',i%2===0?undefined:'final',
        [i%2===0?'Question '+i:'**Answer '+i+'**\n\n```js\nconst n='+i+';\n```']);
      previous=id;
    }
    mapping['tool'] = make('tool','id-40','tool','final',['PRIVATE']);
    mapping['analysis'] = make('analysis','id-40','assistant','analysis',['PRIVATE THOUGHTS']);
    mapping['alternative'] = make('alternative','id-40','assistant','final',['Alternate reply']);
    return { conversation_id:'12345678', current_node:'id-'+(count-1), mapping };
  };
  it('linearizes exactly the selected branch, detects broken/circular parents',()=>{
    const conv=conversation(4);
    expect(linearizeCurrent(conv.mapping,'id-3')).toEqual(['id-0','id-1','id-2','id-3']);
    expect(linearizeCurrent({a:{parent:'b'},b:{parent:'a'}},'a')).toEqual([]);
  });
  it('retains all 80 messages despite a virtualized viewport with unrelated IDs',()=>{
    const conv=conversation();
    const visible=visibleMessages(doc('<main><div data-message-author-role="user" data-message-id="virtual-row">last visible</div></main>'),url,opts);
    const rows=publicMessageTree(conv,visible,'en','12345678')!;
    expect(rows.filter(x=>!x.branch)).toHaveLength(80);
    expect(rows[1]!.text).toContain('const n=1');
    expect(rows.at(-1)!.branch).toBe(true);
    expect(rows.at(-1)!.text).toBe('Alternate reply');
    expect(JSON.stringify(rows)).not.toContain('PRIVATE');
  });
  it('refuses another conversation ID and never exports private channels',()=>{
    expect(publicMessageTree(conversation(8),[], 'ru','other-id')).toBeNull();
    expect(isPublicTurn({author:{role:'assistant'},channel:'analysis',content:{parts:['secret']}})).toBe(false);
    expect(messageContent({content_type:'multimodal_text',parts:['Text',{content_type:'text',text:'More'},{content_type:'image_asset_pointer'}]}))
      .toContain('Text\n\nMore\n\n[Изображение]');
  });
  it('extracts complete API history before attempting DOM scroll, without account-wide requests',async()=>{
    const d=doc('<main><div data-message-author-role="assistant" data-message-id="id-79">DOM last</div></main>');
    d.title='Long discussion - ChatGPT';
    const calls: string[]=[];
    const fakeFetch: typeof fetch = async (input) => {
      const url=String(input);calls.push(url);
      if(url.includes('/backend-api/conversation/12345678'))
        return new Response(JSON.stringify(conversation()),{headers:{'content-type':'application/json'}});
      throw new Error('Unexpected request: '+url);
    };
    const cache={get:()=>undefined,has:()=>false,set:()=>{},delete:()=>{},deletePrefix:()=>{}};
    const out=await chatgpt.extract({url,doc:d,fetch:fakeFetch,cache},opts,()=>{});
    expect(out.items.filter(x=>!x.branch)).toHaveLength(80);
    expect(out.meta).toContainEqual(['Источник','Current conversation']);
    expect(out.warnings).toEqual([]);
    expect(calls).toEqual([
      'https://chatgpt.com/backend-api/conversations/12345678?num_turns=100',
      'https://chatgpt.com/backend-api/conversation/12345678',
    ]);
    expect(formatDoc(out,opts)).toContain('const n=79');
  });
});

it('reports actual record counts during message normalization without exposing message content',()=>{
  const messages=Array.from({length:70},(_,i)=>({id:'m'+i,author:{role:'user'},recipient:'all',content:{content_type:'text',parts:['Message '+i]}}));
  const progress:number[][]=[];
  const rows=publicMessageTree({messages},[],'en',undefined,(done,total)=>progress.push([done,total]));
  expect(rows?.length).toBe(70);
  expect(progress).toEqual([[1,70],[32,70],[64,70],[70,70]]);
});
