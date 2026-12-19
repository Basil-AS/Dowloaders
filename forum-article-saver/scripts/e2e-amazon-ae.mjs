// Amazon.ae listing capture against synthetic pages; no live marketplace requests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {launch,openPopup,cleanup,waitForValue,popupUrl} from './harness.mjs';

const origin='https://www.amazon.ae';
const listing=origin+'/s?k=laptops';
const product=origin+'/dp/B0C1234XYZ/';
const screenshotDir=process.env.E2E_CAPTURE_DIR;
if(screenshotDir)fs.mkdirSync(screenshotDir,{recursive:true});
const ctx=await launch();
try{
  // Use a deterministic same-day reference rate; never depend on live FX in E2E.
  const seed=await ctx.newPage();await seed.goto(popupUrl);
  await seed.evaluate(async()=>{
    const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    await chrome.storage.local.set({'fx:cbr-rates':{rates:{AED:25,EUR:100},effectiveDate:date,requestDate:date,fetchedAt:Date.now(),source:'cbr'}});
  });await seed.close();
  await ctx.route(origin+'/**',route=>{
    const url=new URL(route.request().url());
    if(url.pathname.startsWith('/dp/'))return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:`<html><head><title>Amazon laptop</title><script type="application/ld+json">{"@type":"Product","url":"/dp/B0C1234XYZ/","name":"Amazon laptop"}</script><meta property="og:price:currency" content="AED"></head><body><h1 id="productTitle">Amazon laptop</h1><div id="corePriceDisplay_desktop_feature_div"><span class="a-offscreen">AED 4,299.00</span></div><div class="basisPrice"><span class="a-offscreen">AED 4,999.00</span></div><a id="bylineInfo">Visit the Acme Store</a><div id="availability"><span>In Stock</span></div><div id="feature-bullets">16 GB RAM test description</div><img id="landingImage" data-old-hires="https://images.example.test/laptop.jpg"><table id="productDetails_techSpec_section_1"><tr><th>RAM</th><td>16 GB</td></tr></table></body></html>`});
    return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:`<html><head><title>Amazon laptops</title></head><body><main><div data-component-type="s-search-result" data-asin="B0C1234XYZ"><h2><a href="/gp/product/B0C1234XYZ?ref=sr_1_1"><span>Amazon laptop</span></a></h2><span class="a-price"><span class="a-offscreen">AED 4,299.00</span></span><img class="s-image" src="https://images.example.test/laptop.jpg"></div><section class="recommendations"><div data-component-type="s-search-result" data-asin="B0D5678ABC"><h2><a href="/dp/B0D5678ABC"><span>Recommended laptop</span></a></h2></div></section></main></body></html>`});
  });
  const {pop}=await openPopup(ctx,listing);
  await pop.getByText('Amazon laptop').first().waitFor();
  await pop.locator('.fx-equivalent[data-currency="AED"]').waitFor();
  assert.match((await pop.locator('.fx-equivalent').first().innerText()).replace(/\s/g,''),/107475₽/);
  const formats=pop.locator('.market-format-row .seg');
  assert.deepEqual((await formats.locator('label').allTextContents()).map(text=>text.trim()),['MD','TXT','JSON']);
  if(screenshotDir)await pop.locator('.popup').screenshot({path:`${screenshotDir}/amazon-compact-md.png`,omitBackground:true,scale:'css'});
  if(screenshotDir){
    const {pop:productPopup}=await openPopup(ctx,product);
    await productPopup.locator('.product-price').waitFor();
    assert.equal(await productPopup.locator('.market-panel').evaluate(el=>el.classList.contains('has-product-page')),true);
    assert.equal(await productPopup.locator('.market-prompt-details').count(),1);
    assert.equal(await productPopup.getByRole('button',{name:'Для ИИ'}).count(),1);
    const productPopupHeight=await productPopup.locator('.popup').evaluate(el=>el.getBoundingClientRect().height);
    assert.ok(productPopupHeight<=435,`Compact Pro product popup is ${productPopupHeight}px; Figma frame is 435px`);
    const productFormats=productPopup.locator('.market-format-row .seg');
    await productFormats.locator('label').first().click();
    assert.equal(await productFormats.locator('input[value="md"]').isChecked(),true);
    if(screenshotDir)await productPopup.locator('.popup').screenshot({path:`${screenshotDir}/amazon-product-compact-md.png`,omitBackground:true,scale:'css'});
    await productFormats.locator('label').nth(1).click();
    assert.equal(await productFormats.locator('input[value="txt"]').isChecked(),true);
    await productPopup.locator('.popup').screenshot({path:`${screenshotDir}/amazon-product-compact-txt.png`,omitBackground:true,scale:'css'});
    await productPopup.close();
  }
  await formats.locator('input[value="json"]').check({force:true});
  await pop.getByRole('button',{name:'Начать запись выдачи'}).click();
  const key='uaeSession:amazon';
  await waitForValue(pop,async key=>(await globalThis.__fasReadRecording(key))?.tasks?.length===1,key,{timeout:15000});
  await waitForValue(pop,async key=>{
    const session=(await globalThis.__fasReadRecording(key));
    return session?.products?.some(p=>p.sku==='B0C1234XYZ'&&p.source==='product'&&p.price===4299&&p.brand==='Acme');
  },key,{timeout:30000});
  const saved=await pop.evaluate(async key=>(await globalThis.__fasReadRecording(key)),key);
  assert.equal(saved.tasks[0].state,'done');assert.equal(saved.products.length,1);
  assert.equal(saved.products[0].url,product);assert.equal(saved.products[0].description,'16 GB RAM test description');
  const download=pop.waitForEvent('download',{timeout:15000});download.catch(()=>{});
  await pop.getByRole('button',{name:'Стоп и скачать'}).click();
  const file=await download,data=JSON.parse(fs.readFileSync(await file.path(),'utf8'));
  assert.equal(data.collection.completed,1);assert.equal(data.products[0].sku,'B0C1234XYZ');
  await formats.locator('label').nth(1).click();
  assert.equal(await formats.locator('input[value="txt"]').isChecked(),true);
  if(screenshotDir)await pop.locator('.popup').screenshot({path:`${screenshotDir}/amazon-compact-txt-after.png`,omitBackground:true,scale:'css'});
  const txtDownload=pop.waitForEvent('download',{timeout:15000});txtDownload.catch(()=>{});
  await pop.getByRole('button',{name:'Скачать собранное',exact:true}).click();
  const textFile=await txtDownload,text=fs.readFileSync(await textFile.path(),'utf8');
  assert.ok(textFile.suggestedFilename().endsWith('.txt'));
  assert.match(text,/Amazon laptop/);assert.match(text,/B0C1234XYZ/);
  assert.doesNotMatch(text,/^#{1,6}\s|^\s*[-*]\s/m);
  await pop.getByRole('button',{name:'Только выдача',exact:true}).click();
  const fastFormats=pop.locator('.market-format-row .seg');
  assert.deepEqual((await fastFormats.locator('label').allTextContents()).map(text=>text.trim()),['MD','TXT','JSON']);
  await fastFormats.locator('input[value="txt"]').check();
  const fastKey='fastListing:amazon';
  await pop.getByRole('button',{name:'Начать быстрый сбор',exact:true}).click();
  await pop.locator('.fast-listing-panel').getByText(/Собрано/).waitFor({timeout:15000});
  const fastSession=await pop.evaluate(async key=>globalThis.__fasReadRecording(key),fastKey);
  assert.equal(fastSession?.rows?.length,1);assert.equal(fastSession?.rows?.[0]?.product?.sku,'B0C1234XYZ');
  const fastDownload=pop.waitForEvent('download',{timeout:15000});fastDownload.catch(()=>{});
  await pop.getByRole('button',{name:'Стоп и скачать'}).click();
  const fastFile=await fastDownload,fastText=fs.readFileSync(await fastFile.path(),'utf8');
  assert.ok(fastFile.suggestedFilename().endsWith('.txt'));
  assert.match(fastText,/Amazon laptop/);assert.match(fastText,/B0C1234XYZ/);
  assert.doesNotMatch(fastText,/^#{1,6}\s|^\s*[-*]\s/m);
  console.log('✓ Amazon.ae scoped results, ASIN normalization, queued details, recommendation exclusion and JSON/TXT export');
}finally{await ctx.close();cleanup();}
