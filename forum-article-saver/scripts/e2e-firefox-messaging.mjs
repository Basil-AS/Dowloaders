// Run the packaged popup and background, with a synthetic Ozon page and a fresh Firefox profile.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { firefox } from 'playwright-core';

const {connectWithMaxRetries,findFreeTcpPort} = await import(pathToFileURL(
  path.join(process.env.WEB_EXT_DIR,'lib/firefox/remote.js')
));
const temp = await fs.mkdtemp(path.join(os.tmpdir(),'fas-firefox-receiver-'));
const server = http.createServer();
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const resultUrl = 'http://127.0.0.1:'+server.address().port+'/result';
const productUrl = 'https://www.ozon.ru/product/test-123456/';
const categoryUrl = 'https://www.ozon.ru/category/smartfony-15502/';
const mobileForumUrl='https://4pda.to/forum/index.php?showtopic=777';
const received = new Promise(resolve=>server.on('request',(req,res)=>{
  let body='';
  req.on('data',chunk=>{body+=chunk;});
  req.on('end',()=>{res.end();if(req.url==='/result') resolve(body);});
}));
let context;
try {
  await fs.cp('dist/firefox-mv3',temp,{recursive:true});
  const manifestPath = path.join(temp,'manifest.json');
  const manifest = JSON.parse(await fs.readFile(manifestPath,'utf8'));
  manifest.host_permissions.push('https://www.ozon.ru/*','http://127.0.0.1/*','https://4pda.to/*');
  manifest.background.scripts.push('open-test-popup.js');
  await fs.writeFile(manifestPath,JSON.stringify(manifest));
  // Open the real popup for the fixture tab. Only the temporary test copy changes.
  await fs.writeFile(path.join(temp,'open-test-popup.js'),`
    browser.runtime.onInstalled.addListener(async () => {
      await browser.storage.local.set({ozonSession:{
        id:'previous',active:false,startedAt:new Date(0).toISOString(),products:[],sellers:[],
        lastError:'Error: Could not establish connection. Receiving end does not exist.'
      }});
      const [tab] = await browser.tabs.query({url:${JSON.stringify(categoryUrl)}});
      await browser.tabs.create({url:browser.runtime.getURL('popup.html')+'?tabId='+tab.id});
    });`);
  const popupPath=path.join(temp,'popup.html');
  await fs.writeFile(popupPath,(await fs.readFile(popupPath,'utf8')).replace('</body>','<script src="probe.js"></script></body>'));
  await fs.writeFile(path.join(temp,'probe.js'),`
    (async()=>{
      const tabId=Number(new URLSearchParams(location.search).get('tabId'));
      if (await browser.runtime.sendMessage({type:'fas/ozon-health'}) !== true) throw Error('Background unavailable');
      const watch=await browser.runtime.sendMessage({type:'price-watch',action:'remove',id:'missing'});
      if (!watch?.ok) throw Error('Watch controls unavailable');
      if (!location.hash) {
        const deadline=Date.now()+10000;
        while(!document.querySelector('#ozon-format') || document.body.innerText.includes('Detecting product') ||
          !document.body.innerText.match(/категори|category/i)){
          if(Date.now()>deadline)throw Error('Category did not load: '+document.body.innerText);
          await new Promise(resolve=>setTimeout(resolve,50));
        }
        if(document.body.innerText.includes('Receiving end does not exist')) throw Error('Stopped recording error appeared on category');
        const started=await browser.runtime.sendMessage({type:'fas/ozon-start',tabId,enabled:true,replace:true});
        if(!started?.session?.active)throw Error('Ozon recording did not start');
        const end=Date.now()+15000;
        while(true){
          const s=await browser.runtime.sendMessage({type:'fas/ozon-snapshot'});
          if(s.products.some(p=>p.sku==='654321') && s.listingStats.phase==='waiting')break;
          if(Date.now()>end)throw Error('Ozon listing did not drain: '+JSON.stringify(s.listingStats));
          await new Promise(resolve=>setTimeout(resolve,150));
        }
        await browser.runtime.sendMessage({type:'fas/ozon-listing-rescan',tabId});
        await new Promise(resolve=>setTimeout(resolve,4000));
        const s=await browser.runtime.sendMessage({type:'fas/ozon-snapshot'});
        if(s.products.some(p=>p.sku==='123456'))throw Error('Unrelated open product must not enter listing recording');
        if(s.listingStats.phase!=='waiting'||s.listingStats.attempted!==1||s.listingStats.queued!==0)
          throw Error('Ozon rescan did not stay idle: '+JSON.stringify(s.listingStats));
        await browser.runtime.sendMessage({type:'fas/ozon-stop',tabId});
        const [product]=await browser.tabs.query({url:${JSON.stringify(productUrl)}});
        location.replace(browser.runtime.getURL('popup.html')+'?tabId='+product.id+'#product');
        return null;
      }
      if(location.hash==='#mobile-forum'){
        const deadline=Date.now()+10000;
        while(!document.querySelector('.page-title')?.textContent.includes('Fixture mobile topic')){
          if(Date.now()>deadline)throw Error('Mobile forum was not detected');
          await new Promise(resolve=>setTimeout(resolve,50));
        }
        const context=await browser.tabs.sendMessage(tabId,{type:'fas/page-context'},{frameId:0});
        if(context?.origin!=='https://4pda.to')throw Error('Page context incorrect');
        const r=await browser.tabs.sendMessage(tabId,{type:'fas/run',action:'copy',opts:{lang:'ru',format:'md',percent:100,concurrency:1,delayMs:0,forumCache:false,links:true,images:'none',quotes:true,code:true,maxDepth:99,minScore:-1000,comments:true},template:'{title}',metaHeader:false,fallback:true,theme:'system',recordHistory:false},{frameId:0});
        if(!r?.ok||r.count!==4||!r.text?.includes('Fixture remote 3')||!r.text?.includes('Fixture mobile body'))throw Error('Mobile forum export failed: '+JSON.stringify(r));
        // Explicit mobile execution in installed desktop Gecko. It verifies
        // detached messaging and binary persistence, not the Android OS UI.
        const opts={lang:'ru',format:'md',percent:100,concurrency:1,delayMs:0,forumCache:false,links:true,images:'none',quotes:true,code:true,maxDepth:99,minScore:-1000,comments:true};
        const started=await browser.tabs.sendMessage(tabId,{type:'fas/run',action:'download',opts,template:'{title}',metaHeader:false,fallback:true,theme:'system',recordHistory:false,mobile:true,detached:true},{frameId:0});
        if(!started?.ok||!started.started)throw Error('Mobile task did not acknowledge start: '+JSON.stringify(started));
        let phase;
        const end=Date.now()+10000;
        while(Date.now()<end){
          phase=await browser.runtime.sendMessage({type:'fas/state',tabId});
          if(phase?.kind==='ready'&&phase.inboxId)break;
          if(phase?.kind==='failed')throw Error('Detached export failed: '+phase.text);
          await new Promise(resolve=>setTimeout(resolve,100));
        }
        if(!phase?.inboxId)throw Error('Prepared export missing: '+JSON.stringify(phase));
        await browser.tabs.remove(tabId);
        // Extension-owned file remains accessible after closing the source.
        const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('fas-export-inbox',1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
        const entry=await new Promise((resolve,reject)=>{const q=db.transaction('files','readonly').objectStore('files').get(phase.inboxId);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
        db.close();
        const saved=await entry?.blob.text();
        if(!saved?.includes('Fixture mobile body')||!saved.includes('Fixture remote 3'))throw Error('Persistent mobile file contents missing');
        return 'OK';
      }
      const until=Date.now()+10000;
      while(document.querySelector('.ozon-title')?.textContent!=='Firefox test product'){
        if(Date.now()>until)throw Error('Product missing: '+document.body.innerText.slice(-800));
        await new Promise(resolve=>setTimeout(resolve,50));
      }
      if (!await browser.tabs.sendMessage(tabId,{type:'fas/ping'},{frameId:0})) throw Error('Top frame unavailable');
      const [forum]=await browser.tabs.query({url:${JSON.stringify(mobileForumUrl)}});
      location.replace(browser.runtime.getURL('popup.html')+'?tabId='+forum.id+'#mobile-forum');
      return null;
    })().catch(e=>String(e)).then(body=>body && fetch(${JSON.stringify(resultUrl)},{method:'POST',body}));`);
  const port = await findFreeTcpPort();
  context = await firefox.launchPersistentContext('',{headless:true,args:['-start-debugger-server',String(port)],
    firefoxUserPrefs:{'devtools.debugger.remote-enabled':true,'devtools.debugger.prompt-connection':false}});
  await context.route(productUrl,route=>route.fulfill({contentType:'text/html',body:
    '<html><body><script type="application/ld+json">'+JSON.stringify({'@type':'Product',sku:'123456',name:'Firefox test product',offers:{price:150,priceCurrency:'RUB'}})+'</script></body></html>'}));
  await context.route('https://www.ozon.ru/product/item-654321/',route=>route.fulfill({contentType:'text/html',body:
    '<html><body><script type="application/ld+json">'+JSON.stringify({'@type':'Product',sku:'654321',name:'Listing item',offers:{price:150,priceCurrency:'RUB'}})+'</script></body></html>'}));
  await context.route(categoryUrl,route=>route.fulfill({contentType:'text/html',body:'<html><title>Category</title><body><div data-widget="tileGridDesktop"><a href="/product/item-654321/">Item</a></div></body></html>'}));
  const mobileRequests=[];
  await context.route('https://4pda.to/**',route=>{
    const offset=new URL(route.request().url()).searchParams.get('st');
    mobileRequests.push(offset);
    if(offset && ['10','20','30'].includes(offset)){
      const n=Number(offset)/10;
      return route.fulfill({contentType:'text/html; charset=utf-8',body:`<div data-post="${123+n}"><div class="post_header"><span class="post_date"><a href="?showtopic=777&amp;p=${123+n}">#${1+10*n}</a></span></div><div class="post_body">Fixture remote ${n}</div></div>`});
    }
    if(offset!==null)return route.fulfill({status:403,body:'Must use loaded page'});
    return route.fulfill({contentType:'text/html; charset=utf-8',body:'<html><head><title>Fixture mobile topic</title></head><body><div class="topic_title_post">Fixture mobile topic</div><div class="pagination"><a>4 страниц</a><span class="pagecurrent">1</span><a href="?showtopic=777&amp;st=30">»</a></div><div data-post="123"><div class="post_header"><span class="post_nick"><a href="?showuser=1">Fixture author</a></span><span class="post_date">08.12.26, 10:00 | <a href="?showtopic=777&amp;p=123">#1</a></span></div><div class="post_body">Fixture mobile body</div></div></body></html>'});
  });
  const forum=await context.newPage();await forum.goto(mobileForumUrl);
  const category=await context.newPage();
  await category.goto(categoryUrl);
  const tab=await context.newPage();
  await tab.goto(productUrl);
  const remote=await connectWithMaxRetries({port});
  try {await remote.installTemporaryAddon(temp,false);} finally {remote.disconnect();}
  const timeout=AbortSignal.timeout(70000);
  const outcome=await Promise.race([received,new Promise((_,reject)=>timeout.addEventListener('abort',()=>reject(Error('Firefox popup did not report a result'))))]);
  assert.equal(outcome,'OK');
  assert.deepEqual(mobileRequests,[null,'10','20','30','10','20','30'],'each export must fetch only the three remote pages');
  console.log('Firefox installed add-on: popup, background, Ozon, and mobile-layout 4PDA export, detached execution and persistent inbox OK (desktop Gecko, not Fenix)');
} finally { await context?.close();server.close();await fs.rm(temp,{recursive:true,force:true}); }
