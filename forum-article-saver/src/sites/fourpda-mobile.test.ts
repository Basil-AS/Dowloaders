import { describe,it,expect,vi } from 'vitest';
import { TtlCache } from '../core/cache';
import { DEFAULT_SETTINGS,toExtractOptions } from '../core/settings-model';
import { fourpda,parsePosts,snapshotPosts,detectPagination,decodeForumHtml } from './fourpda';
import type { PageCache,PageSnapshot } from '../core/page-cache';
import { ExportReadError } from '../core/export-failure';

// Minimized synthetic layout based on ForPDA TopicParser.kt and TopicBodyParser.java.
// No live forum posts, profile data or cookies in this fixture.
const doc=(s:string)=>new DOMParser().parseFromString('<html><head><title>Fixture topic</title></head><body>'+s+'</body></html>','text/html');
const post=(id:number,n=id)=>'<a name="entry'+id+'"></a><div data-post="'+id+'"><div class="post_header"><span class="post_nick"><a href="?showuser=123" data-av="x">Fixture author</a></span><span class="post_date">Сегодня, 08:15 | <a href="?showtopic=7&amp;view=findpost&amp;p='+id+'">#'+n+'</a></span></div><div class="post_body">Сообщение '+id+' <strong>жирный</strong><div class="post-block quote"><div class="block-title">Цитата: Test</div><div class="block-body">Цитата</div></div></div></div>';
const nav=(page:number,total=3,size=10)=>'<div class="pagination"><a href="#">'+total+' страниц</a> <a href="?showtopic=7&amp;st=0">1</a> <span class="pagecurrent">'+page+'</span> <a href="?showtopic=7&amp;st='+((total-1)*size)+'">»</a></div>';
const opts=toExtractOptions({...DEFAULT_SETTINGS,lang:'ru',format:'md',forumCache:false,concurrency:1});
const options={...opts,percent:100};
const url=new URL('https://4pda.to/forum/index.php?showtopic=7&st=20');
describe('4PDA mobile skin',()=>{
  it('reads the author, date, permalink number, body and deduplicates nested/unrelated data-post blocks',()=>{
    const seen=new Set<string>();
    const d=doc(post(1234,17)+post(1234,17)+'<div data-post="456"><div class="post_body">Fake without header</div></div>');
    expect(parsePosts(d,opts,seen)).toMatchObject([{id:'17',author:'Fixture author',date:'Сегодня, 08:15'}]);
    expect(parsePosts(d,opts,seen)).toEqual([]);
    const p=parsePosts(d,opts,new Set())[0]!;
    expect(p.text).toContain('Сообщение 1234');
    expect(p.text).toContain('**жирный**');
  });
  it('keeps stable post IDs and normalizes relative dates without destroying mobile number links',()=>{
    const d=doc(post(1234,17));
    const s=snapshotPosts(d,new Date(2026,11,8,12));
    expect(s.ids).toEqual(['1234']);
    expect(parsePosts(doc(s.html),opts,new Set())[0]).toMatchObject({id:'17',date:'08.12.2026, 08:15'});
  });
  it('infers real page size from mobile navigation, not the desktop default or links inside a post',()=>{
    const d=doc(nav(3)+post(1).replace('</strong>','</strong>'+nav(1,99,20)));
    expect(detectPagination(d,url)).toEqual({perPage:10,totalPages:3});
    expect(()=>detectPagination(doc('<div class="pagination"><a>3 страниц</a><span class="pagecurrent">1</span></div>'+post(1)),new URL('https://4pda.to/forum/?showtopic=7'))).toThrow('verified page size');
  });
  it('does not request the already loaded mobile document; other pages are collected in correct order',async()=>{
    const calls:number[]=[];
    const fetcher=vi.fn<typeof fetch>(async input=>{
      const st=Number(new URL(String(input)).searchParams.get('st'));calls.push(st);
      if(st===20)return new Response('Must not download current page',{status:403});
      return new Response('<html><body>'+post(st===0?100:200,st===0?1:11)+'</body></html>',{headers:{'content-type':'text/html; charset=utf-8'}});
    });
    const result=await fourpda.extract({url,doc:doc(nav(3)+post(300,21)),fetch:fetcher,cache:new TtlCache()},options,()=>{});
    expect(calls).toEqual([0,10]);
    expect(result.items.map(x=>x.id)).toEqual(['1','11','21']);
    expect(result.items[0]?.text).toContain('Сообщение 100');
    expect(result.warnings).toEqual([]);
  });
  it('exports a loaded single page offline without making a network request',async()=>{
    const fetcher=vi.fn<typeof fetch>(async()=>{throw Error('offline');});
    const result=await fourpda.extract({url:new URL('https://4pda.to/forum/?showtopic=7'),doc:doc(post(100)),fetch:fetcher,cache:new TtlCache()},options,()=>{});
    expect(result.items).toHaveLength(1);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('writes and reads mobile snapshots via existing persistent cache',async()=>{
    const stored=new Map<number,PageSnapshot>();
    const db:PageCache={async list(){return [...stored.values()].map(({html,...meta})=>meta);},async read(_s,p){return stored.get(p)??null;},async write(s){stored.set(s.page,s);return true;},async clear(){stored.clear();}};
    const fetcher=vi.fn<typeof fetch>(async()=>new Response(post(1)));
    const result=await fourpda.extract({url:new URL('https://4pda.to/forum/?showtopic=7'),doc:doc(post(100)),fetch:fetcher,cache:new TtlCache(),pageCache:db},{...options,forumCache:true},()=>{});
    expect(result.items).toHaveLength(1);expect(stored.get(0)?.ids).toEqual(['100']);expect(fetcher).not.toHaveBeenCalled();
    const cached=await fourpda.extract({url:new URL('https://4pda.to/forum/?showtopic=7'),doc:doc(post(100)),fetch:fetcher,cache:new TtlCache(),pageCache:db},{...options,forumCache:true,partial:true},()=>{});
    expect(cached.items).toHaveLength(1);
  });
  it('reports an actual empty HTML page without assuming anti-bot protection',async()=>{
    const fetcher=vi.fn<typeof fetch>(async()=>new Response('<html><body>Changed layout</body></html>'));
    const p=fourpda.extract({url:new URL('https://4pda.to/forum/?showtopic=7'),doc:doc(''),fetch:fetcher,cache:new TtlCache()},options,()=>{});
    await expect(p).rejects.toMatchObject({code:'NO_POSTS',message:expect.stringContaining('HTML получен')});
    await expect(p).rejects.toBeInstanceOf(ExportReadError);
  });
  it('decodes UTF-8 and Windows-1251 without corrupting Cyrillic',()=>{
    const bytes=new TextEncoder().encode('Привет');
    expect(decodeForumHtml(bytes.buffer,'text/html; charset=UTF-8')).toBe('Привет');
    expect(decodeForumHtml(bytes.buffer,null)).toBe('Привет');
    const cp=new Uint8Array([0xcf,0xf0,0xe8,0xe2,0xe5,0xf2]);
    expect(decodeForumHtml(cp.buffer,'text/html; charset=windows-1251')).toBe('Привет');
    expect(decodeForumHtml(cp.buffer,null)).toBe('Привет');
  });
});
