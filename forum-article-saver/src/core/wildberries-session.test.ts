import {describe,expect,it} from 'vitest';
import {summarizeWb} from './wildberries-session-model';
import type {WbSession} from './wildberries-session';

describe('WB export queue summary',()=>{
  it('retains task identity and error without exposing local tab IDs',()=>{
    const s:WbSession={id:'fixture',active:false,paused:false,startedAt:'2025-01-01T10:00:00Z',stoppedAt:'2025-01-01T10:01:00Z',includeListing:true,products:[],sellers:[],failures:1,lastError:'TIMEOUT',
      tasks:[{url:'https://www.wildberries.ru/catalog/500000001/detail.aspx',kind:'product',state:'pending',tabId:1},
        {url:'https://www.wildberries.ru/seller/123',kind:'store',state:'failed',error:'TIMEOUT',tabId:2},
        {url:'https://www.wildberries.ru/catalog/500000002/detail.aspx',kind:'product',state:'done',tabId:3}]};
    const result=summarizeWb(s);
    expect(result).toMatchObject({phase:'stopped',active:false,sessionId:'fixture',taskCount:3,completed:1,pending:1,failed:1,
      pendingTasks:[{url:s.tasks[0]!.url,kind:'product'}],failedTasks:[{url:s.tasks[1]!.url,kind:'store',error:'TIMEOUT'}]});
    expect(JSON.stringify(result)).not.toContain('tabId');
  });
});
