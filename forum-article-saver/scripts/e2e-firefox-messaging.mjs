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
  manifest.host_permissions.push('https://www.ozon.ru/*','http://127.0.0.1/*');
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
        const [product]=await browser.tabs.query({url:${JSON.stringify(productUrl)}});
        location.replace(browser.runtime.getURL('popup.html')+'?tabId='+product.id+'#product');
        return null;
      }
      const until=Date.now()+10000;
      while(document.querySelector('.ozon-title')?.textContent!=='Firefox test product'){
        if(Date.now()>until)throw Error('Product missing: '+document.body.innerText.slice(-800));
        await new Promise(resolve=>setTimeout(resolve,50));
      }
      if (!await browser.tabs.sendMessage(tabId,{type:'fas/ping'},{frameId:0})) throw Error('Top frame unavailable');
      return 'OK';
    })().catch(e=>String(e)).then(body=>body && fetch(${JSON.stringify(resultUrl)},{method:'POST',body}));`);
  const port = await findFreeTcpPort();
  context = await firefox.launchPersistentContext('',{headless:true,args:['-start-debugger-server',String(port)],
    firefoxUserPrefs:{'devtools.debugger.remote-enabled':true,'devtools.debugger.prompt-connection':false}});
  await context.route(productUrl,route=>route.fulfill({contentType:'text/html',body:
    '<html><body><script type="application/ld+json">'+JSON.stringify({'@type':'Product',sku:'123456',name:'Firefox test product',offers:{price:150,priceCurrency:'RUB'}})+'</script></body></html>'}));
  await context.route(categoryUrl,route=>route.fulfill({contentType:'text/html',body:'<html><title>Category</title></html>'}));
  const category=await context.newPage();
  await category.goto(categoryUrl);
  const tab=await context.newPage();
  await tab.goto(productUrl);
  const remote=await connectWithMaxRetries({port});
  try {await remote.installTemporaryAddon(temp,false);} finally {remote.disconnect();}
  const timeout=AbortSignal.timeout(25000);
  const outcome=await Promise.race([received,new Promise((_,reject)=>timeout.addEventListener('abort',()=>reject(Error('Firefox popup did not report a result'))))]);
  assert.equal(outcome,'OK');
  console.log('Firefox installed add-on: popup, background, watch controls and product read OK');
} finally { await context?.close();server.close();await fs.rm(temp,{recursive:true,force:true}); }
