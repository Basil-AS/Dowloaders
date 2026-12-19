import { describe, expect, it } from 'vitest';
import { githubRequest } from './github-request';
import { GitHubApi } from '../sites/github/api';
import { ONE, MANY } from '../sites/github/queries';

const sender={frameId:0,tab:{id:1},url:'https://github.com/o/r/issues'};
const get={type:'fas/fetch',url:'https://api.github.com/repos/o/r/issues'} as const;
const variables={o:'o',r:'r',n:1,after:null};
const post=(query:string,v=variables)=>({...get,method:'POST',url:'https://api.github.com/graphql',body:JSON.stringify({query,variables:v})});

describe('GitHub background request policy',()=>{
  it('only accepts a matching top-level page',()=>{
    expect(githubRequest(get,sender)?.url.href).toBe(get.url);
    expect(githubRequest(get,{...sender,frameId:1})).toBeNull();
    expect(githubRequest(get,{...sender,url:'https://example.org/o/r'})).toBeNull();
    expect(githubRequest(get,{...sender,url:'https://github.com/o/other'})).toBeNull();
    expect(githubRequest({...get,method:'PUT'},sender)).toBeNull();
    expect(githubRequest({...get,url:'https://api.github.com/user'},sender)).toBeNull();
    expect(githubRequest({...get,url:'https://raw.githubusercontent.com/o/r/main/test.md'},sender)).not.toBeNull();
    expect(githubRequest({...get,url:'https://api.github.com/repos/o/r/commits/feature%2Ftest'},sender)).not.toBeNull();
  });
  it('rebuilds the two known discussion reads and rejects other operations',()=>{
    expect(githubRequest(post(ONE),sender)?.body).toBe(post(ONE).body);
    expect(JSON.parse(githubRequest(post(MANY),sender)!.body!).variables).toEqual({o:'o',r:'r',after:null});
    expect(githubRequest(post('query { viewer { login } }'),sender)).toBeNull();
    expect(githubRequest(post(ONE,{...variables,r:'other'}),sender)).toBeNull();
    expect(githubRequest({...post(ONE),body:'{'},sender)).toBeNull();
  });
  it('keeps API pagination on the original repository',async()=>{
    const seen:string[]=[];
    const api=new GitHubApi(async input=>{
      seen.push(String(input));
      return Response.json([seen.length],seen.length===1?{headers:{link:'<https://api.github.com/repositories/123/issues?page=2>; rel="next"'}}:{});
    });
    expect(await api.paginate('/repos/o/r/issues')).toEqual([1,2]);
    expect(seen[1]).toBe(get.url+'?page=2');
  });
});
