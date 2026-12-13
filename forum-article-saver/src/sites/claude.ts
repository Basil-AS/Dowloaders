import type { Item } from '../core/types';
import { conversationSite } from './chat-dom';

interface Message {
  uuid:string;
  parent_message_uuid?:string;
  created_at?:string;
  sender:string;
  text?:string;
  content?:{type:string;text?:string}[];
}
interface Thread {
  uuid:string;
  chat_messages:Message[];
  current_leaf_message_uuid:string;
}

export function claudeBranch(data:Thread,id:string,ru:boolean):Item[]|null{
  if(data.uuid!==id||!Array.isArray(data.chat_messages))return null;
  const messages=new Map(data.chat_messages.map(m=>[m.uuid,m]));
  if(messages.size!==data.chat_messages.length)return null;
  const chain:Message[]=[];
  let key=data.current_leaf_message_uuid;
  while(key&&key!=='00000000-0000-4000-8000-000000000000'){
    const message=messages.get(key);
    if(!message)return null;
    messages.delete(key); // Cycles and missing parents invalidate this branch.
    chain.push(message);
    key=message.parent_message_uuid??'';
  }
  const rows:Item[]=[];
  for(const m of chain.reverse()){
    if(m.sender!=='human'&&m.sender!=='assistant')continue;
    const text=m.content?.length?m.content.filter(b=>b.type==='text'&&typeof b.text==='string')
      .map(b=>b.text).join('\n\n'):m.text;
    if(typeof text!=='string'||!text.trim())continue;
    const user=m.sender==='human';
    rows.push({id:m.uuid,parentId:rows.at(-1)?.id,role:user?'user':'assistant',
      author:user?(ru?'Пользователь':'User'):'Claude',date:m.created_at??'',text,
      score:null,level:0,replyTo:null});
  }
  return rows;
}

export const claude=conversationSite({
  id:'claude',name:'Claude',origin:'https://claude.ai',
  path:/^\/(?:chat|share)\/([\w-]+)\/?$/,
  user:'[data-testid="user-message"]',
  assistant:'[data-testid="assistant-message"],.font-claude-response,[data-testid="transcript-row"] .standard-markdown',
  omit:'[data-testid*="thinking"],[data-testid*="tool-"],.thinking-block,.tool-result',
  async archive(ctx,id,ru){
    if(!ctx.url.pathname.startsWith('/chat/'))return null;
    // Reuse only a same-origin path already loaded for the open conversation.
    // Discard all original query parameters and never request an account list.
    const entries=ctx.doc.defaultView?.performance?.getEntriesByType('resource')??[];
    for(const entry of entries.slice().reverse()){
      const url=new URL(entry.name,ctx.url);
      const match=url.pathname.match(/^\/api\/organizations\/([\da-f-]+)\/chat_conversations\/([\w-]+)$/i);
      if(url.origin!==ctx.url.origin||match?.[2]!==id)continue;
      const endpoint=new URL(url.pathname,ctx.url);
      endpoint.search='tree=True&rendering_mode=messages';
      const timeout=AbortSignal.timeout(20000);
      const response=await ctx.fetch(endpoint.href,{credentials:'same-origin',cache:'no-store',redirect:'error',
        signal:ctx.signal?AbortSignal.any([ctx.signal,timeout]):timeout});
      if(!response.ok||Number(response.headers.get('content-length'))>32*1024*1024)return null;
      const body=await response.text();
      if(body.length>32*1024*1024)return null;
      return claudeBranch(JSON.parse(body),id,ru);
    }
    return null;
  },
});
