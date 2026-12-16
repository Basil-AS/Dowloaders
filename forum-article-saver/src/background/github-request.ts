import type { Msg } from '../core/messages';
import { parseGithub } from '../sites/github/url';
import { ONE, MANY } from '../sites/github/queries';

type Request = Extract<Msg, {type:'fas/fetch'}>;
type Sender = {url?:string; frameId?:number; tab?:{id?:number}};

function discussionBody(body:unknown,owner:string,repo:string):string|null {
  if(typeof body!=='string'||body.length>16384)return null;
  const {query,variables:v}=JSON.parse(body);
  if((query!==ONE&&query!==MANY)||v?.o!==owner||v?.r!==repo)return null;
  if(v.after!==null&&typeof v.after!=='string')return null;
  if(query===ONE&&(!Number.isSafeInteger(v.n)||v.n<1))return null;
  // Build a fresh request. Never relay arbitrary operations, extra fields or duplicate keys.
  return JSON.stringify({query,variables:{o:owner,r:repo,...(query===ONE?{n:v.n}:{}),after:v.after}});
}

/** Only the top-level GitHub adapter may request reads for its current repository. */
export function githubRequest(m:Request,sender:Sender):{url:URL;body?:string}|null {
  if(sender.frameId!==0||sender.tab?.id==null||!sender.url||typeof m.url!=='string')return null;
  try {
    const source=new URL(sender.url);
    if(source.origin!=='https://github.com')return null;
    const g=parseGithub(source);
    if(!g)return null;
    const url=new URL(m.url);
    if(url.protocol!=='https:'||url.port||url.username||url.password||url.hash)return null;
    if(m.method==='POST'){
      if(url.href!=='https://api.github.com/graphql')return null;
      const body=discussionBody(m.body,g.owner,g.repo);
      return body?{url,body}:null;
    }
    if(m.method!==undefined&&m.method!=='GET'&&m.method!=='HEAD')return null;
    const repo='/'+g.owner+'/'+g.repo;
    if(url.hostname==='raw.githubusercontent.com'){
      return url.pathname.startsWith(repo+'/')?{url}:null;
    }
    if(url.hostname!=='api.github.com')return null;
    const base='/repos'+repo;
    if(!url.pathname.startsWith(base))return null;
    const suffix=url.pathname.slice(base.length);
    return !suffix||/^\/(?:commits\/[^/]+|git\/trees\/[^/]+|(?:issues|pulls)(?:\/\d+)?(?:\/(?:comments|reviews))?)$/.test(suffix)?{url}:null;
  } catch {
    return null;
  }
}
