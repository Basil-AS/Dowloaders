import { beforeEach,expect,it,vi } from 'vitest';
const store=vi.hoisted(()=>({data:{} as Record<string,unknown>,writes:0}));
vi.mock('wxt/browser',()=>({browser:{runtime:{getManifest:()=>({version:'test'})},storage:{local:{
  get:async(k:string)=>({[k]:store.data[k]}),set:async(v:Record<string,unknown>)=>{store.writes++;Object.assign(store.data,v);},remove:async(k:string)=>{delete store.data[k];}
}}}}));
import {clearDiagnostics,logDiagnostic,readDiagnostics,sanitizeDiagnostic} from './diagnostics';
beforeEach(async()=>{await clearDiagnostics();});
it('strips URLs, free text, credentials and arbitrary response data',()=>{
  const e=sanitizeDiagnostic({site:'AliExpress',stage:'html',code:'HTML_SHELL',item:'https://aliexpress.ru/?token=SECRET',detail:{code:'HTML_SHELL',status:200,bytes:480000,skeleton:true,raw:'SECRET'} as never,html:'SECRET'} as never);
  expect(e).toMatchObject({site:'AliExpress',detail:{code:'HTML_SHELL',status:200,skeleton:true}});
  expect(JSON.stringify(e)).not.toContain('SECRET');
  expect(e?.item).toBeUndefined();
});
it('serializes parallel events, caps at 600, and clears',async()=>{
  await Promise.all(Array.from({length:620},(_,i)=>logDiagnostic({site:i%2?'AliExpress':'Ozon',stage:'queue-result',code:'OK',item:String(1000+i)})));
  const report=await readDiagnostics();
  expect(report.events).toHaveLength(600);
  expect(report.events[0]?.item).toBe('1020');
  await clearDiagnostics();expect((await readDiagnostics()).events).toEqual([]);
});

it('records only known catalog kinds and numeric discovery counts',()=>{
  expect(sanitizeDiagnostic({site:'AliExpress',stage:'discover',code:'OK',catalog:'category',discovered:6})).toMatchObject({catalog:'category',discovered:6});
  const invalid=sanitizeDiagnostic({site:'AliExpress',stage:'discover',code:'OK',catalog:'SECRET',discovered:-1} as never);
  expect(invalid?.catalog).toBeUndefined();expect(invalid?.discovered).toBeUndefined();
});

it('records safe Android export diagnostics without raw page contents or arbitrary adapter names',()=>{
  expect(sanitizeDiagnostic({site:'Export',stage:'phase',code:'NO_POSTS',adapter:'4pda',platform:'android',layout:'mobile',discovered:0})).toMatchObject({adapter:'4pda',platform:'android',layout:'mobile',code:'NO_POSTS',discovered:0});
  const bad=sanitizeDiagnostic({site:'Export',stage:'phase',code:'NO_POSTS',adapter:'https://example.test/SECRET',platform:'PRIVATE',layout:'PRIVATE',html:'SECRET'} as never);
  expect(JSON.stringify(bad)).not.toMatch(/SECRET|PRIVATE/);
});

it('records bounded 4PDA page progress and never arbitrary page text',()=>{
  const e=sanitizeDiagnostic({site:'4PDA',stage:'download',code:'NO_POSTS',tabId:4,done:129,total:180,failed:1,page:130,current:'SECRET'} as never);
  expect(e).toMatchObject({site:'4PDA',stage:'download',code:'NO_POSTS',tabId:4,done:129,total:180,failed:1,page:130});
  expect(JSON.stringify(e)).not.toContain('SECRET');
  expect(sanitizeDiagnostic({site:'4PDA',stage:'parse',code:'OK',page:-1,done:Infinity} as never)?.page).toBeUndefined();
});

it('batches simultaneous writes, preserves task correlation and removes unknown fields',async()=>{
  store.writes=0;
  const taskId='m123abcd-123-456';
  await Promise.all(Array.from({length:40},(_,i)=>logDiagnostic({site:'4PDA',stage:'download',code:'RUN',taskId,page:i+1,httpStatus:200})));
  const report=await readDiagnostics();
  expect(store.writes).toBe(1);
  expect(report.events.map(e=>e.page)).toEqual(Array.from({length:40},(_,i)=>i+1));
  expect(report.events[0]).toMatchObject({taskId,httpStatus:200});
  const bad=sanitizeDiagnostic({site:'4PDA',stage:'gate',code:'WAIT',taskId:'token=SECRET',httpStatus:900,waitMs:-1,command:'PRIVATE'} as never);
  expect(JSON.stringify(bad)).not.toMatch(/SECRET|PRIVATE|httpStatus|waitMs/);
});

it('records only known lifecycle causes and omits the unknown total',async()=>{
  const {diagnosticDetails}=await import('./diagnostic-view');
  const event={site:'ChatGPT',stage:'lifecycle',code:'INTERRUPTED',done:7,total:0} as const;
  const line=diagnosticDetails(sanitizeDiagnostic({...event,interruption:'discarded'})!,true);
  expect(line).toContain('Вкладка выгружена');
  expect(line).not.toContain('7/0');
  expect(sanitizeDiagnostic({...event,interruption:'other' as never})?.interruption).toBeUndefined();
});

it('uses the whitelisted DeepSeek adapter for cancellation diagnostics without recording conversation data',()=>{
  expect(sanitizeDiagnostic({site:'DeepSeek',adapter:'deepseek',stage:'control',command:'cancel',code:'OK'})).toMatchObject({site:'DeepSeek',adapter:'deepseek',command:'cancel'});
});

it('accepts public store package/extension IDs only for store sites and rejects URLs/tokens',()=>{
  expect(sanitizeDiagnostic({site:'Google Play',stage:'request',code:'BLOCKED',httpStatus:403,item:'com.thaddeus.jaxxboxremote'})).toMatchObject({site:'Google Play',httpStatus:403,item:'com.thaddeus.jaxxboxremote'});
  expect(sanitizeDiagnostic({site:'AppGallery',stage:'delivery',code:'OK',item:'C12345'})).toMatchObject({site:'AppGallery',item:'C12345'});
  expect(sanitizeDiagnostic({site:'Chrome Web Store',stage:'delivery',code:'OK',item:'meeidfhagnjhdnbpikinacccpdmdogop'})).toMatchObject({site:'Chrome Web Store',item:'meeidfhagnjhdnbpikinacccpdmdogop'});
  expect(sanitizeDiagnostic({site:'Firefox Add-ons',stage:'delivery',code:'OK',item:'ublock-origin'})).toMatchObject({site:'Firefox Add-ons',item:'ublock-origin'});
  expect(sanitizeDiagnostic({site:'Google Play',stage:'request',code:'FAILED',item:'https://play.google.com/?token=SECRET'})?.item).toBeUndefined();
  expect(sanitizeDiagnostic({site:'Ozon',stage:'request',code:'FAILED',item:'com.thaddeus.jaxxboxremote'})?.item).toBeUndefined();
});
