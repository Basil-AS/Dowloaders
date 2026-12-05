import { describe, expect, it } from 'vitest';
import { GitHubApi } from './api';
import { getCompleteGitTree } from './complete-tree';

const json=(data:unknown)=>new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});
describe('GitHub complete tree recovery',()=>{
  it('uses the single recursive endpoint for small complete trees',async()=>{
    const calls:string[]=[];
    const api=new GitHubApi((async(input)=>{
      calls.push(String(input));
      return json({truncated:false,tree:[
        {path:'src/main.ts',type:'blob',sha:'m1',size:10},
        {path:'src',type:'tree',sha:'directory'},
      ]});
    }) as typeof fetch);
    const entries=await getCompleteGitTree(api,'o','r','sha1');
    expect(entries.map(x=>x.path)).toEqual(['src/main.ts','src']);
    expect(calls).toHaveLength(1);
  });
  it('recovers all files when GitHub truncates the recursive result',async()=>{
    const calls:string[]=[];
    const api=new GitHubApi((async(input)=>{
      const u=new URL(String(input));calls.push(u.pathname+u.search);
      const path=u.pathname;
      if(u.searchParams.get('recursive')==='1')
        return json({truncated:true,tree:[{path:'README.md',type:'blob',sha:'readme',size:4}]});
      if(path.endsWith('/trees/commit'))
        return json({truncated:false,tree:[
          {path:'README.md',type:'blob',sha:'readme',size:4},
          {path:'src',type:'tree',sha:'tree-src'},
        ]});
      if(path.endsWith('/trees/tree-src'))
        return json({truncated:false,tree:[
          {path:'a.ts',type:'blob',sha:'a',size:5},
          {path:'deep',type:'tree',sha:'tree-deep'},
        ]});
      if(path.endsWith('/trees/tree-deep'))
        return json({truncated:false,tree:[{path:'b.ts',type:'blob',sha:'b',size:8}]});
      return new Response('Not found',{status:404});
    }) as typeof fetch);
    const entries=await getCompleteGitTree(api,'o','r','commit');
    expect(entries.filter(x=>x.type==='blob').map(x=>x.path)).toEqual(['README.md','src/a.ts','src/deep/b.ts']);
    expect(calls).toHaveLength(4);
  });
  it('never exports partial trees when a nested tree is missing or truncated',async()=>{
    const api=new GitHubApi((async(input)=>{
      const u=new URL(String(input));
      if(u.searchParams.get('recursive')==='1')return json({truncated:true,tree:[]});
      if(u.pathname.endsWith('/trees/commit'))return json({truncated:false,tree:[{path:'src',type:'tree',sha:'missing'}]});
      return new Response('Not found',{status:404});
    }) as typeof fetch);
    await expect(getCompleteGitTree(api,'o','r','commit')).rejects.toThrow();
  });
});
