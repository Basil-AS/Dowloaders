import {describe,it,expect} from 'vitest';
import {recordingKeys,recoveryStopRecord,parseRecoveryRequest,localDataKeys,retainedAliCooldown,recoveryBans} from './recovery-model';
const now=Date.now(),request={version:1,id:'fixture-id',action:'clear',scope:'ozon',at:now,bans:{}};
describe('recovery data boundaries',()=>{
  it('scopes destructive recovery to both recording modes of the chosen provider',()=>{
    expect(recordingKeys('ozon')).toEqual(['ozonSession','fastListing:ozon']);
    expect(recordingKeys('lavka')).toEqual(['uaeSession:lavka','fastListing:lavka']);
    expect(new Set(recordingKeys()).size).toBe(recordingKeys().length);
    expect(recordingKeys()).toContain('aliSession');expect(recordingKeys()).toContain('wbSession');
  });
  it('rejects arbitrary keys, actions, scopes and malformed requests',()=>{
    expect(parseRecoveryRequest(request)).toMatchObject(request);
    for(const bad of [{...request,scope:'ghToken'},{...request,scope:'__proto__'},{...request,action:'clear-all'},{...request,action:'reset-local'},{...request,version:2},null,[]])
      expect(parseRecoveryRequest(bad)).toBeNull();
  });
  it('stops Ozon independently of its normal control path, preserving its queue and products',()=>{
    const s={id:'fixture',active:true,paused:false,products:[{sku:'123'}],listingQueue:[{sku:'456'}],listingEnabled:true,listingGeneration:3,listingStats:{attempted:7,added:1,failed:2,queued:1,phase:'collecting'},lastError:'CONTROL_FAILED'};
    const stopped=recoveryStopRecord('ozonSession',s,now)!;
    expect(stopped).toMatchObject({id:s.id,active:false,paused:false,products:s.products,listingQueue:s.listingQueue,listingEnabled:false,listingGeneration:4,listingStats:{attempted:7,added:1,failed:2,queued:1,phase:'paused'},lastError:'CONTROL_FAILED',recoveryStopped:true});
    expect(s.active).toBe(true);
    expect(recoveryStopRecord('ozonSession',stopped,now)).toBeNull();
  });
  it('keeps task errors, bumps durable generations, and never invents or deletes malformed data',()=>{
    const s={active:true,generation:1,rows:[{key:'fixture'}],tasks:[{state:'failed',error:'TIMEOUT'}]};
    for(const key of ['fastListing:lavka','uaeSession:lavka'])expect(recoveryStopRecord(key,s,now)).toMatchObject({active:false,generation:2,rows:s.rows,tasks:s.tasks});
    for(const value of [undefined,null,[],42,'invalid',{active:false}])expect(recoveryStopRecord('ozonSession',value,now)).toBeNull();
  });
  it('reset-local allows only extension data and excludes unknown keys, credentials and restrictions',()=>{
    expect(localDataKeys(['history','fasDiagnosticLog','priceWatch:fixture','customs:cbr-rate','fx:cbr-rates','ghToken','settings','priceBlock:AliExpress','priceWatchIntervalMinutes','someOtherKey'])).toEqual(['history','fasDiagnosticLog','priceWatch:fixture','customs:cbr-rate','fx:cbr-rates']);
  });
  it('preserves the longest known host and AliExpress cooldowns',()=>{
    expect(recoveryBans({'example.test':{until:now+60000,status:429}},{'example.test':{until:now+120000,status:403},'expired.test':{until:now-1,status:429}})).toEqual({'example.test':{until:now+120000,status:403}});
    expect(retainedAliCooldown({pausedUntil:now+60000},now+120000,now)).toBe(now+120000);
    expect(retainedAliCooldown({pausedUntil:now-1},now+120000,now)).toBeNull();
  });
});
