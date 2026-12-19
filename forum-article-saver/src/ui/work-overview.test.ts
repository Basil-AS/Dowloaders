import {describe,it,expect} from 'vitest';
import type {RecordingSummary,WorkOverview} from '../core/messages';
import {needsWorkPolling,selectWorkOverview} from './work-overview';
const session=(patch:Partial<RecordingSummary>={}):RecordingSummary=>({active:true,count:3,paused:false,error:false,pending:0,failed:0,...patch});
const fixture=():WorkOverview=>({marketplace:[],recordings:{ozon:0,ali:0,wb:0},pauses:{ozon:false,ali:false,wb:false},sessions:{ozon:null,ali:null,wb:null},tabs:[]});
describe('work overview model',()=>{
  it('only polls while work may change without a notification',()=>{
    const w=fixture();expect(needsWorkPolling(w)).toBe(false);
    w.sessions.ozon=session({paused:true,pending:100});expect(needsWorkPolling(w)).toBe(false);
    w.sessions.wb=session({active:false});expect(needsWorkPolling(w)).toBe(false);
    w.sessions.ali=session();expect(needsWorkPolling(w)).toBe(true);
    w.sessions.ali=null;w.tabs=[{tabId:1,phase:{kind:'run'}}];expect(needsWorkPolling(w)).toBe(true);
    w.tabs=[{tabId:1,phase:{kind:'done'}}];expect(needsWorkPolling(w)).toBe(false);
    w.marketplace=[{id:1,site:'Ozon',tabId:1,kind:'product',item:'example'}];expect(needsWorkPolling(w)).toBe(true);
  });
  it('groups tasks by provider and separates active, paused and archived recordings',()=>{
    const w=fixture();
    w.sessions.ozon=session();w.sessions.ali=session({paused:true});w.sessions.wb=session({active:false});
    w.sessions.ggsel=session({active:false,count:8});
    w.marketplace=[{id:1,site:'Ozon',tabId:2,kind:'product',item:'example'}];
    w.tabs=[{tabId:3,phase:{kind:'run'}},{tabId:4,phase:{kind:'done'}}];
    const model=selectWorkOverview(w,'overview');
    expect(model.active.map(r=>r.market.key)).toEqual(['ozon','ali']);
    expect(model.archived.map(r=>r.market.key)).toEqual(['wb','ggsel']);
    expect(model.visible[0]?.items.map(t=>t.id)).toEqual([1]);
    expect(model).toMatchObject({running:2,paused:1,saved:2});
    expect(selectWorkOverview(w,'collections').tabs).toEqual([]);
    expect(selectWorkOverview(w,'tasks').archived).toEqual([]);
    expect(selectWorkOverview(w,'export','ozon').visible.map(r=>r.market.key)).toEqual(['ali']);
  });
});
