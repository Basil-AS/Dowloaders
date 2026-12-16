// Real browser profile upgrade: legacy storage -> installed candidate -> restart.
import assert from 'node:assert/strict';
import {launch,seedLegacyPriceProfile,optionsUrl,cleanup,waitForValue} from './harness.mjs';
const id='ozon:123456',key='priceWatch:'+id;
const now=Date.now();
const point=(at,price)=>({at,source:'page',price,currency:'RUB',original:null,dutyRub:0,dutyApproximate:false,card:null,coupon:null,discount:null,offer:null,terms:[]});
const legacy={id,url:'https://www.ozon.ru/product/example-123456/',market:'Ozon',title:'Upgrade fixture',points:[point(now-1000,300),point(now-2000,310),point(now-1000,299)],next:0,checked:now,error:'',notify:false,intervalMinutes:0};
let ctx;
try{
  await seedLegacyPriceProfile({[key]:legacy,priceWatchIntervalMinutes:60});
  ctx=await launch();
  const options=await ctx.newPage();await options.goto(optionsUrl+'#monitor');
  await options.locator('.watch-item').getByText('Upgrade fixture',{exact:true}).waitFor();
  await waitForValue(options,async key=>{
    const d=await globalThis.__fasWatchState([key,'priceWatchIntervalMinutes']);
    return d[key]?.points.length===3&&d.priceWatchIntervalMinutes===60;
  },key);
  const loaded=await options.evaluate(async key=>(await globalThis.__fasWatchState(key))[key],key);
  assert.deepEqual(loaded,legacy,'migration must not reorder or collapse observations');
  assert.deepEqual(await options.evaluate(async key=>(await chrome.storage.local.get(key))[key],key),legacy,'migration keeps original backup');
  await ctx.close();ctx=await launch();
  const second=await ctx.newPage();await second.goto(optionsUrl+'#monitor');
  await second.locator('.watch-item').getByText('Upgrade fixture',{exact:true}).waitFor();
  assert.deepEqual(await second.evaluate(async key=>(await globalThis.__fasWatchState(key))[key],key),legacy);
  const removed=await second.evaluate(id=>chrome.runtime.sendMessage({type:'price-watch',action:'remove',id}),id);
  assert.deepEqual(removed,{ok:true});
  await waitForValue(second,()=>document.querySelectorAll('.watch-item').length===0);
  assert.equal(await second.evaluate(async key=>(await chrome.storage.local.get(key))[key],key),undefined,'explicit removal deletes legacy backup');
  await ctx.close();ctx=await launch();
  const third=await ctx.newPage();await third.goto(optionsUrl+'#monitor');
  await third.locator('#watch-default-interval').waitFor();
  await waitForValue(third,async key=>(await globalThis.__fasWatchState(key))[key]===undefined,key);
  assert.equal(await third.locator('.watch-item').count(),0);
  console.log('OK: installed upgrade preserves legacy history and interval across restart; explicit delete stays deleted');
}finally{await ctx?.close();cleanup();}
