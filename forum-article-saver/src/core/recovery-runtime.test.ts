import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
const store=vi.hoisted(()=>{
  const local:Record<string,unknown>={},session:Record<string,unknown>={};
  const area=(data:Record<string,unknown>)=>({
    get:vi.fn(async(keys:string|string[]|null)=>keys===null?{...data}:Object.fromEntries((typeof keys==='string'?[keys]:keys).filter(k=>Object.hasOwn(data,k)).map(k=>[k,data[k]]))),
    set:vi.fn(async(values:Record<string,unknown>)=>{Object.assign(data,values);}),
    remove:vi.fn(async(keys:string|string[])=>{for(const key of typeof keys==='string'?[keys]:keys)delete data[key];}),
    getKeys:vi.fn(async()=>Object.keys(data))
  });
  return {local,session,localApi:area(local),sessionApi:area(session),reload:vi.fn()};
});
vi.mock('wxt/browser',()=>({browser:{storage:{local:store.localApi,session:store.sessionApi},runtime:{reload:store.reload}}}));
import {initializeRecovery,waitForRecovery,requestRecovery,abandonRecovery} from './recovery-runtime';
import {RECOVERY_REQUEST,RECOVERY_RESULT} from './recovery-model';
const seed=(action:'stop'|'clear'|'reset-local',scope='all',id='fixture-1')=>{
  store.local[RECOVERY_REQUEST]={version:1,id,action,scope,at:Date.now(),bans:{'example.test':{until:Date.now()+60000,status:429}}};
};
const session={id:'fixture',active:true,paused:true,products:[{name:'fixture'}],tasks:[{state:'pending'}]};
let deleteDb:ReturnType<typeof vi.fn>;
beforeEach(()=>{
  for(const key of Object.keys(store.local))delete store.local[key];
  for(const key of Object.keys(store.session))delete store.session[key];
  vi.clearAllMocks();
  deleteDb=vi.fn(()=>{const req:{onsuccess?:()=>void;onerror?:()=>void;onblocked?:()=>void}={};queueMicrotask(()=>req.onsuccess?.());return req;});
  vi.stubGlobal('indexedDB',{deleteDatabase:deleteDb});
});
afterEach(()=>vi.unstubAllGlobals());
describe('cold-start recovery',()=>{
  it('does nothing on normal startup',async()=>{
    expect(await initializeRecovery()).toBeUndefined();await waitForRecovery();
    expect(store.localApi.set).not.toHaveBeenCalled();expect(deleteDb).not.toHaveBeenCalled();
  });
  it('soft recovery retains data and generic bans and removes only stale phases',async()=>{
    seed('stop');store.local.ozonSession={...session,listingQueue:[{sku:'1'}],listingEnabled:true,listingGeneration:4};
    store.local['uaeSession:lavka']={...session,generation:1};store.local.history=[{id:'fixture'}];store.local.ghToken='fixture-token';
    store.session.fasPhases={'1':{kind:'run'}};store.session.fasRecentWebTab={id:1};
    const boot=initializeRecovery();await waitForRecovery();expect(await boot).toMatchObject({status:'done',stopped:2,removed:0});
    expect(store.local.ozonSession).toMatchObject({active:false,products:session.products,listingQueue:[{sku:'1'}],listingGeneration:5});
    expect(store.local['uaeSession:lavka']).toMatchObject({active:false,generation:2,tasks:session.tasks});
    expect(store.local.history).toEqual([{id:'fixture'}]);expect(store.local.ghToken).toBe('fixture-token');
    expect(store.session.fasPhases).toBeUndefined();expect(store.session.fasRecentWebTab).toBeUndefined();expect(store.session.fasBans).toHaveProperty(['example.test']);
    expect(store.local[RECOVERY_REQUEST]).toBeUndefined();expect(deleteDb).not.toHaveBeenCalled();
  });
  it('clears malformed selected recordings while retaining other providers',async()=>{
    seed('clear','ozon');store.local.ozonSession='malformed';store.local['fastListing:ozon']={invalid:true};
    store.local.aliSession={...session,pausedUntil:Date.now()+60000};
    const result=await initializeRecovery();expect(result).toMatchObject({status:'done',removed:2,stopped:1});
    expect(store.local.ozonSession).toBeUndefined();expect(store.local['fastListing:ozon']).toBeUndefined();
    expect(store.local.aliSession).toMatchObject({active:false,products:session.products});
    expect(store.local['priceBlock:AliExpress']).toBe((store.local.aliSession as {pausedUntil:number}).pausedUntil);
  });
  it('reset-local deletes only named keys and its own databases; retains token, settings, cooldown and unknown data',async()=>{
    seed('reset-local');const until=Date.now()+60000;
    Object.assign(store.local,{aliSession:{...session,pausedUntil:until},'priceWatch:fixture':{},history:[],fasDiagnosticLog:[],ghToken:'fixture-token',settings:{theme:'dark'},other:'keep','priceBlock:Ozon':until});
    expect(await initializeRecovery()).toMatchObject({status:'done',removed:4});
    expect(deleteDb.mock.calls.map(x=>x[0])).toEqual(['fas-recordings-v4','fas-ozon-v4','fas-price-history-v4','fas-page-cache','fas-export-inbox']);
    expect(store.local).toMatchObject({ghToken:'fixture-token',settings:{theme:'dark'},other:'keep','priceBlock:Ozon':until,'priceBlock:AliExpress':until});
    for(const key of ['aliSession','priceWatch:fixture','history','fasDiagnosticLog',RECOVERY_REQUEST])expect(store.local[key]).toBeUndefined();
  });
  it('database failure holds startup, retains the request, and never replays automatically',async()=>{
    seed('reset-local');deleteDb.mockImplementationOnce(()=>{const req:{onblocked?:()=>void}={};queueMicrotask(()=>req.onblocked?.());return req;});
    expect(await initializeRecovery()).toMatchObject({status:'failed',error:'DATABASE'});
    await expect(waitForRecovery()).rejects.toThrow('RECOVERY_REQUIRED');
    expect(store.local[RECOVERY_REQUEST]).toBeDefined();
    expect(await initializeRecovery()).toMatchObject({status:'failed'});expect(deleteDb).toHaveBeenCalledTimes(1);
    seed('reset-local','all','fixture-retry');expect(await initializeRecovery()).toMatchObject({status:'done'});
    await expect(waitForRecovery()).resolves.toBeUndefined();
  });
  it('does not reapply a completed marker and does not accept a malformed destructive request',async()=>{
    seed('clear','ozon');store.local[RECOVERY_RESULT]={id:'fixture-1',status:'done',stopped:0,removed:0,at:Date.now()};store.local.ozonSession={...session};
    await initializeRecovery();expect(store.local.ozonSession).toEqual(session);
    seed('clear','ghToken','fixture-invalid');store.local.ghToken='fixture-token';
    expect(await initializeRecovery()).toMatchObject({status:'failed',error:'INVALID_REQUEST'});
    expect(store.local.ghToken).toBe('fixture-token');
  });
  it('stages the exact request before reloading and allows cancellation without deleting unrelated state',async()=>{
    store.session.fasBans={'example.test':{until:Date.now()+60000,status:429}};
    await requestRecovery('clear','lavka');
    expect(store.local[RECOVERY_REQUEST]).toMatchObject({action:'clear',scope:'lavka',version:1,bans:store.session.fasBans});
    expect(store.reload).toHaveBeenCalledTimes(1);
    expect(store.localApi.set.mock.invocationCallOrder[0]).toBeLessThan(store.reload.mock.invocationCallOrder[0]!);
    await abandonRecovery();expect(store.local[RECOVERY_REQUEST]).toBeUndefined();expect(store.reload).toHaveBeenCalledTimes(2);
  });
});
