import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { TtlCache } from '../core/cache';
import { DEFAULT_SETTINGS,toExtractOptions } from '../core/settings-model';
import { forumScope,summarizePages,type PageCache,type PageSnapshot } from '../core/page-cache';
import { fourpda,snapshotPosts } from './fourpda';
import { PausedError } from '../core/http';

const url=new URL('https://4pda.to/forum/index.php?showtopic=7');
const settings=toExtractOptions({...DEFAULT_SETTINGS,forumCache:true,lang:'en',concurrency:1});
const scope=forumScope(url,20)!;
const page=(ids:number[])=>'<html><body>'+ids.map(id=>'<table class="ipbtable" data-post="'+id+'"><tr><td class="row2" id="ph-'+id+'-d2">01.01.24, 10:00</td><td><span class="normalname"><a>user'+id+'</a></span><a title="Ссылка на это сообщение">'+id+'</a></td><td><div class="postcolor">post '+id+' <strong>bold</strong></div></td></tr></table>').join('')+'</body></html>';
const title=(n:number)=>new DOMParser().parseFromString('<html><body><h1 itemprop="name">Topic</h1><span class="pagelink-menu">'+n+' страниц</span></body></html>','text/html');
function store(){
 const data=new Map<string,PageSnapshot>();
 const api:PageCache={
  async list(s){return [...data.values()].filter(r=>r.scope===s).map(({html,...meta})=>meta);},
  async read(s,p){return data.get(s+'|'+p)??null;},
  async write(r){data.set(r.scope+'|'+r.page,r);return true;},
  async clear(s){for(const [k,v] of data)if(v.scope===s)data.delete(k);}
 };
 return {api,data};
}
function server(pages:number[][],blocked?:number){
 const calls:number[]=[];
 const fetcher=(async(u:string)=>{
  const p=Number(new URL(u).searchParams.get('st'))/20;calls.push(p);
  return p===blocked?new Response('',{status:429}):new Response(page(pages[p]??[]));
 }) as unknown as typeof fetch;
 return {fetcher,calls};
}
async function run(db:PageCache,rows:number[][],opts= settings,blocked?:number,cache=new TtlCache()){
 const s=server(rows,blocked);
 const done=fourpda.extract({url,doc:title(rows.length),fetch:s.fetcher,cache,pageCache:db},opts,()=>{}).then(v=>({v}),e=>({e}));
 await vi.advanceTimersByTimeAsync(300000);
 return {...await done,calls:s.calls} as {v?:Awaited<ReturnType<typeof fourpda.extract>>;e?:unknown;calls:number[]};
}
describe('Persistent 4PDA page cache',()=>{
 beforeEach(()=>vi.useFakeTimers());afterEach(()=>vi.useRealTimers());
 it('only refreshes the previous tail and fetches new pages with a fresh tab cache',async()=>{
  const {api,data}=store();
  const a=await run(api,[[1],[2],[3]]);
  expect(a.calls).toEqual([0,1,2]);expect(a.v?.items).toHaveLength(3);expect(data.size).toBe(3);
  const b=await run(api,[[1],[2],[3,4],[5]],{...settings,format:'md'});
  expect(b.calls).toEqual([2,3]);expect(b.v?.items.map(i=>i.id)).toEqual(['1','2','3','4','5']);
  expect(b.v?.cacheStats).toEqual({reused:2,downloaded:2});
  expect(b.v?.items[0]?.text).toContain('**bold**');
  const c=await run(api,[[1],[2],[3,4],[5]]);
  expect(c.calls).toEqual([3]);expect(c.v?.items).toHaveLength(5);
  expect(summarizePages(await api.list(scope))[0]?.pages).toBe(4);
 });
 it('rebuilds when the saved page prefix shifts',async()=>{
  const {api}=store();await run(api,[[1],[2],[3]]);
  const r=await run(api,[[2],[3],[4]]);
  expect(r.calls).toEqual([2,0,1]);expect(r.v?.items.map(i=>i.id)).toEqual(['2','3','4']);
  expect(r.v?.warnings.join(' ')).toContain('cache rebuilt');
 });
 it('retains successful pages on 429 and resumes in a new tab',async()=>{
  const {api,data}=store();const a=await run(api,[[1],[2],[3]],settings,2);
  expect(a.e).toBeInstanceOf(PausedError);expect(data.size).toBe(2);
  const b=await run(api,[[1],[2],[3]],{...settings,resume:true});
  expect(b.calls).toEqual([1,2]);expect(b.v?.items).toHaveLength(3);
 });
 it('disabled mode does not read or write persistent cache',async()=>{
  const {api,data}=store();const spy=vi.spyOn(api,'list');
  const r=await run(api,[[1],[2]],{...settings,forumCache:false});
  expect(r.v?.items).toHaveLength(2);expect(spy).not.toHaveBeenCalled();expect(data.size).toBe(0);
 });
 it('progress and output survive eviction of the 128-entry resume LRU when cache is disabled',async()=>{
   const {api}=store(), rows=Array.from({length:140},(_,i)=>[i+1]);
   const s=server(rows), updates:number[]=[];
   const result=fourpda.extract({url,doc:title(rows.length),fetch:s.fetcher,cache:new TtlCache(30*60_000,Date.now,128),pageCache:api},
     {...settings,forumCache:false},p=>{if(p.stage==='download')updates.push(p.done);});
   await vi.advanceTimersByTimeAsync(300000);
   const v=await result;
   expect(v.items.map(i=>Number(i.id))).toEqual(rows.flat());
   expect(updates.at(-1)).toBe(140);
   expect(updates.every((n,i)=>i===0||n>=updates[i-1]!)).toBe(true);
 });
 it('does not silently lose pages after persistent writes fail',async()=>{
   const {api}=store(), rows=Array.from({length:8},(_,i)=>[i+1]);
   vi.spyOn(api,'write').mockResolvedValue(false);
   const result=await run(api,rows,settings,undefined,new TtlCache(30*60_000,Date.now,2));
   expect(result.v?.items.map(i=>Number(i.id))).toEqual(rows.flat());
   expect(result.v?.warnings.join(' ')).toContain('could not be cached');
   expect(api.write).toHaveBeenCalledTimes(1);
 });
 it('keeps failed-page counts distinct from validated pages',async()=>{
   const {api}=store(), s=server([[1],[],[3]]), updates:import('../core/types').Progress[]=[];
   const result=fourpda.extract({url,doc:title(3),fetch:s.fetcher,cache:new TtlCache(),pageCache:api},settings,p=>updates.push(p));
   await vi.advanceTimersByTimeAsync(300000);
   const v=await result;
   expect(v.items.map(i=>i.id)).toEqual(['1','3']);
   expect(updates).toContainEqual(expect.objectContaining({page:2,pageError:'NO_POSTS',failed:1}));
   expect(updates.at(-1)).toMatchObject({done:2,total:3,failed:1,stage:'parse'});
 });
 it('keeps only post blocks, strips executable elements, preserves stable dates',()=>{
  const d=new DOMParser().parseFromString('<html><body><div>navigation</div><table class="ipbtable" data-post="10"><tr><td class="row2" id="ph-10-d2">Сегодня, 08:15</td><td><div class="postcolor" onclick="evil()">Text<script>evil()</script><a href="/forum/">Link</a></div></td></tr></table></body></html>','text/html');
  const s=snapshotPosts(d,new Date(2026,11,2,12));
  expect(s.ids).toEqual(['10']);expect(s.html).toContain('02.12.2026, 08:15');expect(s.html).not.toMatch(/navigation|evil|<script/);
 });
 it('isolates host, topic and page size; rejects other origins',()=>{
  expect(forumScope(new URL('https://evil.test/?showtopic=7'),20)).toBeNull();
  expect(forumScope(url,40)).not.toBe(scope);
  expect(forumScope(new URL('https://4pda.ru/forum/?showtopic=7'),20)).not.toBe(scope);
 });
});
