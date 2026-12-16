// Synthetic SSR shell + normal browser hydration. No live marketplace traffic.
import assert from 'node:assert/strict';
import {launchLocal,openPopup,cleanup, waitForValue } from './harness.mjs';
const origin='https://aliexpress.ru',search=origin+'/wholesale?SearchText=fixture';
const ids=['5550000000001','5550000000002'];
const sku='12000000000000001';
const url=id=>origin+'/item/'+id+'.html?sku_id='+sku;
const requests=[],hydrations=[];
const shell=(id,hydrate)=>{
  const data={widgets:[{widgetId:'bx/GlowAsyncProductContextWidget/0.16.0',props:{id,activeSkuId:sku,name:'Rendered phone '+id,price:null,description:'',characteristics:[],delivery:null}}],extParams:{cookie:'PRIVATE_COOKIE_DO_NOT_LOG'}};
  // No price is embedded in the shell: only a real page executing JS
  // can fetch and insert the separate hydration response.
  const script=hydrate?'<script>setTimeout(async()=>{const r=await fetch("/fixture-hydrate/'+id+'");document.getElementById("shell").outerHTML=await r.text();setTimeout(()=>{document.getElementById("characteristics_anchor").innerHTML=\'<div class="HazeProductCharacteristics_ProductCharacteristicsItem__item__fixture"><div class="HazeProductCharacteristics_ProductCharacteristicsItem__nameContainer__fixture"><span class="HazeProductCharacteristics_ProductCharacteristicsItem__name__fixture">Вес с упаковкой, г</span></div><div>750</div></div>\';document.getElementById("description_anchor").innerHTML=\'<p>Delayed description</p>\';},2400);},400)</script>':'';
  return '<html><head><title>Rendered phone '+id+'</title></head><body><h1 class="HazeProductDescription_HazeProductDescription__name__fixture">Rendered phone '+id+'</h1><div id="shell" class="HazeProductPrice_Skeleton__root__fixture"></div><script id="__AER_DATA__" type="application/json">'+JSON.stringify(data)+'</script>'+script+'</body></html>';
};
const {ctx,close}=await launchLocal({extraHosts:{'aliexpress.ru':({url:u,headers})=>{
  if(u.pathname.startsWith('/fixture-hydrate/')){
    hydrations.push(u.pathname.split('/').at(-1));
    return {status:200,body:'<div class="HazeProductPrice_SnowPrice__container__fixture"><span class="HazeProductPrice_SnowPrice__mainM__fixture">1 234 ₽</span></div><div style="height:1200px"></div><div id="characteristics_anchor"></div><div id="description_anchor" class="SnowProductContent_SnowProductContent__content__fixture"></div>'};
  }
  const id=u.pathname.match(/^\/item\/(\d+)\.html$/)?.[1];
  if(id){
    requests.push({id,dest:headers['sec-fetch-dest']??''});
    return {status:200,body:shell(id,headers['sec-fetch-dest']==='document')};
  }
  return {status:200,body:'<html><body><div class="SnowSearchProductFeed_List__grid__fixture">'+ids.map(id=>'<a href="'+url(id)+'"><h2>Rendered phone '+id+'</h2><div>1 100 ₽</div></a>').join('')+'</div></body></html>'};
}}});
try{
  const browserErrors=[];
  ctx.on('page',p=>{p.on('pageerror',e=>browserErrors.push({type:'pageerror',message:e.message}));p.on('requestfailed',r=>browserErrors.push({type:'requestfailed',url:new URL(r.url()).pathname,error:r.failure()?.errorText}));});
  const {page,pop}=await openPopup(ctx,search);
  await pop.locator('#ali-listing').check();
  await pop.getByRole('button',{name:'Начать запись'}).click();
  await waitForValue(pop,async()=>{
    const s=(await globalThis.__fasReadRecording('aliSession'));
    return s?.products.length===2&&s.products.every(p=>p.source==='product'&&p.price===1234&&p.description==='Delayed description'&&p.characteristics.some(x=>x.value==='750'))&&s.tasks.every(t=>t.state==='done');
  },null,{timeout:45000}).catch(async error=>{
    const s=await pop.evaluate(async()=>(await globalThis.__fasReadRecording('aliSession')));
    const report=await pop.evaluate(()=>chrome.runtime.sendMessage({type:'fas/debug-read'}));
    console.error('Rendered Ali recovery data:',JSON.stringify({requests,hydrations,browserErrors,products:s?.products.map(p=>({id:p.id,source:p.source,price:p.price,description:!!p.description,characteristics:p.characteristics?.length,partial:p.partial})),tasks:s?.tasks?.map(t=>({state:t.state,error:t.error})),events:report?.events?.filter(e=>['html','render-result','queue-result','messaging'].includes(e.stage))}));
    throw error;
  });
  const session=await pop.evaluate(async()=>(await globalThis.__fasReadRecording('aliSession')));
  const report=await pop.evaluate(()=>chrome.runtime.sendMessage({type:'fas/debug-read'}));
  console.log('Hydration diagnostics:',JSON.stringify({requests,hydrations,mode:session.renderedProducts,events:report?.events}));
  assert.equal(session.renderedProducts,true);
  assert.deepEqual(hydrations,ids,'both products must execute the hydration request');
  assert.equal(session.paused,false);
  assert.equal(page.url(),search,'source tab must remain unchanged');
  assert.equal(requests.filter(r=>r.dest!=='document').length,1,'only first HTML shell is fetched');
  assert.deepEqual(requests.filter(r=>r.dest==='document').map(r=>r.id),ids);
  await waitForValue(pop,async()=>!(await chrome.tabs.query({})).some(t=>t.url?.includes('/item/')),null,{timeout:5000});
  const debug=pop.locator('details.debug-panel');
  assert.equal(await debug.evaluate(e=>e.open),false,'diagnostics must be collapsed initially');
  await debug.locator('summary').click();
  await debug.getByText('HTML_SHELL',{exact:false}).first().waitFor();
  assert.ok(report.events.some(e=>e.code==='HTML_SHELL'&&e.detail?.status===200&&e.detail?.skeleton===true));
  assert.equal(report.events.filter(e=>e.stage==='render-result'&&e.code==='OK').length,2);
  assert.doesNotMatch(JSON.stringify(report),/PRIVATE_COOKIE|SearchText|extParams/);
  console.log('OK: HAR-shaped shell detected; both hydrated products saved, helper tabs closed, local log available');
}finally{await close();cleanup();}
