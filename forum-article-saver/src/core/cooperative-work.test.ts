import {describe,it,expect,vi} from 'vitest';
import {createWorkBudget} from './cooperative-work';
describe('time-budgeted work',()=>{
  it('does not delay fast rows and yields once a time slice is consumed',async()=>{
    let time=0;
    const yieldTask=vi.fn(async()=>{time+=100;});
    const budget=createWorkBudget({sliceMs:12,now:()=>time,yieldTask});
    for(let i=0;i<10000;i++)expect(budget.checkpoint()).toBeUndefined();
    expect(budget.yields).toBe(0);
    time=12;await budget.checkpoint();expect(yieldTask).toHaveBeenCalledTimes(1);
    expect(budget.checkpoint()).toBeUndefined();
    time+=11;expect(budget.checkpoint()).toBeUndefined();
    time++;await budget.checkpoint();
    expect(budget.yields).toBe(2);
  });
  it('rejects invalid time slices',()=>expect(()=>createWorkBudget({sliceMs:0})).toThrow('INVALID_WORK_BUDGET'));
});
