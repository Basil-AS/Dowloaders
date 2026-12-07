import assert from 'node:assert/strict';
import fs from 'node:fs';
import { launch,openPopup,optionsUrl,cleanup } from './harness.mjs';
const ctx=await launch(),url='https://4pda.to/forum/index.php?showtopic=777';
let rows=[[1],[2],[3]],calls=[];
const post=id=>'<table class="ipbtable" data-post="'+id+'"><tr><td class="row2" id="ph-'+id+'-d2">01.01.24, 10:00</td><td><span class="normalname">user'+id+'</span><a title="Ссылка на это сообщение">'+id+'</a></td><td><div class="postcolor">post '+id+'</div></td></tr></table>';
const enc=s=>Buffer.from([...s].map(c=>{const n=c.charCodeAt(0);return n>=0x410&&n<=0x44f?n-0x410+0xc0:n<128?n:63;}));
try{
 await ctx.route('https://4pda.to/**',r=>{
  const u=new URL(r.request().url()),st=u.searchParams.get('st');
  if(st===null)return r.fulfill({status:200,contentType:'text/html; charset=utf-8',body:'<html><body><h1 itemprop="name">Cache test topic</h1><span class="pagelink-menu">'+rows.length+' страниц</span></body></html>'});
  const p=Number(st)/20;calls.push(p);
  return r.fulfill({status:200,contentType:'text/html; charset=windows-1251',body:enc('<html><body>'+rows[p].map(post).join('')+'</body></html>')});
 });
 const save=async({page,pop})=>{
  const dl=page.waitForEvent('download',{timeout:20000});dl.catch(()=>{});
  await pop.getByRole('button',{name:/^(Сохранить как|Save as)/}).click();
  const d=await dl;await pop.waitForSelector('.status p.ok',{timeout:20000});
  return fs.readFileSync(await d.path(),'utf8');
 };
 const a=await openPopup(ctx,url);
 await a.pop.locator('#pda-cache').check();
 await a.pop.waitForTimeout(300);
 const first=await save(a);assert.ok(first.includes('post 1')&&first.includes('post 3'));
 assert.deepEqual([...calls].sort((a,b)=>a-b),[0,1,2]);
 await a.pop.close();await a.page.close();
 rows=[[1],[2],[3,4],[5]];calls=[];
 const b=await openPopup(ctx,url);
 await b.pop.getByText('В кэше: 3 стр.',{exact:false}).waitFor();
 const second=await save(b);
 assert.deepEqual([...calls].sort((a,b)=>a-b),[2,3]);
 for(let id=1;id<=5;id++)assert.ok(second.includes('post '+id));
 assert.match(await b.pop.textContent('.status p'),/Из кэша: 2.*Загружено: 2/);
 const opt=await ctx.newPage();await opt.goto(optionsUrl);
 await opt.locator('#cache').getByText('Cache test topic',{exact:true}).waitFor();
 assert.match(await opt.locator('#cache').innerText(),/Страниц: 4/);
 await opt.getByRole('button',{name:'Удалить кэш темы'}).click();
 await opt.getByRole('dialog').getByRole('button',{name:'Удалить',exact:true}).click();
 await opt.locator('#cache').getByText('Кэш пуст',{exact:true}).waitFor();
 await opt.reload();
 await opt.locator('#cache').getByText('Кэш пуст',{exact:true}).waitFor();
 console.log('✓ 4PDA persistent cache across tabs, incremental requests, settings list and deletion');
}finally{await ctx.close();cleanup();}
