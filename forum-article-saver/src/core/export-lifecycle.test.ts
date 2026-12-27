import {describe,it,expect} from 'vitest';
import {acceptsExportPhase,canCancelExportPhase,supportsExportCancellation} from './export-lifecycle';
import type {TabPhase} from './messages';
import {conversationProviders} from '../sites/conversation-catalog';

const run:TabPhase={kind:'run',runId:'fixture-a',adapter:'chatgpt'};
const done:TabPhase={...run,kind:'done'};
describe('shared export lifecycle',()=>{
  it('only admits distinct, identified starts and one terminal result per run',()=>{
    expect(acceptsExportPhase(undefined,run)).toBe(true);
    expect(acceptsExportPhase(run,run)).toBe(false);
    expect(acceptsExportPhase(done,run)).toBe(false);
    expect(acceptsExportPhase(undefined,{kind:'run'})).toBe(false);
    expect(acceptsExportPhase(run,done)).toBe(true);
    expect(acceptsExportPhase(done,done)).toBe(false);
    expect(acceptsExportPhase(done,{...run,kind:'failed',text:'late failure'})).toBe(false);
    expect(acceptsExportPhase(undefined,done)).toBe(false);
  });
  it('fences replaced runs and mismatched adapters',()=>{
    const replacement:TabPhase={...run,runId:'fixture-b'};
    expect(acceptsExportPhase(run,replacement)).toBe(true);
    expect(acceptsExportPhase(replacement,done)).toBe(false);
    expect(acceptsExportPhase(run,{...done,adapter:'claude'})).toBe(false);
    expect(acceptsExportPhase(run,{...run,kind:'cancelled',text:'Stopped'})).toBe(true);
  });
  it('shares cancellation capabilities with all registered AI, forum, article and GitHub adapters',()=>{
    for(const adapter of ['4pda','habr','reddit','discourse','xenforo','github','generic',...Object.keys(conversationProviders)]){
      expect(supportsExportCancellation(adapter)).toBe(true);
      expect(canCancelExportPhase({...run,adapter})).toBe(true);
    }
    for(const adapter of ['unknown','constructor','',undefined]){
      expect(supportsExportCancellation(adapter)).toBe(false);
      expect(canCancelExportPhase({...run,adapter})).toBe(false);
    }
    expect(canCancelExportPhase(done)).toBe(false);
    expect(canCancelExportPhase({...run,runId:undefined})).toBe(false);
  });
});
