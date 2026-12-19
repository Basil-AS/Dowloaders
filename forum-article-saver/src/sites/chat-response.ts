/** Bound conversation responses before allocating the complete JSON string.
 * Fetch exposes decoded bytes, even when Content-Length is absent or
 * describes compressed transfer bytes. Do not retain response contents on error. */
export class ChatResponseLimitError extends Error{
  constructor(){super('CHAT_RESPONSE_LIMIT');this.name='ChatResponseLimitError';}
}
export function discardChatResponse(response:Response){
  void response.body?.cancel().catch(()=>{});
}
export async function readChatText(response:Response,limit:number,signal?:AbortSignal):Promise<{text:string;bytes:number}>{
  if(signal?.aborted){discardChatResponse(response);signal.throwIfAborted();}
  const declared=Number(response.headers.get('content-length')??0);
  if(!Number.isSafeInteger(limit)||limit<1||declared>limit){
    discardChatResponse(response);throw new ChatResponseLimitError();
  }
  if(!response.body)return {text:'',bytes:0};
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
  const chunks:string[]=[];
  let bytes=0,pending='';
  const abort=()=>{void reader.cancel().catch(()=>{});};
  signal?.addEventListener('abort',abort,{once:true});
  try{
    for(;;){
      signal?.throwIfAborted();
      const {done,value}=await reader.read();
      signal?.throwIfAborted();
      if(done)break;
      if(value.byteLength>limit-bytes)throw new ChatResponseLimitError();
      bytes+=value.byteLength;pending+=decoder.decode(value,{stream:true});
      if(pending.length>=65536){chunks.push(pending);pending='';}
    }
    pending+=decoder.decode();if(pending)chunks.push(pending);
    return {text:chunks.join(''),bytes};
  }catch(error){abort();throw error;}
  finally{signal?.removeEventListener('abort',abort);reader.releaseLock();}
}
