// @vitest-environment node
import {describe,it,expect} from 'vitest';
import {ChatResponseLimitError,readChatText} from './chat-response';

describe('bounded chat response reader',()=>{
  it('counts UTF-8 bytes and preserves characters split across chunks',async()=>{
    const text='{"text":"Привет 🌍"}',data=new TextEncoder().encode(text);
    const response=new Response(new ReadableStream<Uint8Array>({
      start(c){for(const byte of data)c.enqueue(Uint8Array.of(byte));c.close();}
    }));
    expect(await readChatText(response,data.length)).toEqual({text,bytes:data.length});
  });
  it.each([undefined,'1'])('cancels a chunked over-limit response (declared length %s)',async(length)=>{
    let reads=0,cancelled=false;
    const response=new Response(new ReadableStream<Uint8Array>({
      pull(c){reads++;c.enqueue(new Uint8Array([65,66]));},
      cancel(){cancelled=true;},
    }),{headers:length?{'content-length':length}:{}});
    await expect(readChatText(response,3)).rejects.toBeInstanceOf(ChatResponseLimitError);
    expect(cancelled).toBe(true);expect(reads).toBeLessThanOrEqual(3);
  });
  it('cancels a declared oversized body without reading it',async()=>{
    let cancelled=false;
    const response=new Response(new ReadableStream<Uint8Array>({cancel(){cancelled=true;}}),{headers:{'content-length':'100'}});
    await expect(readChatText(response,10)).rejects.toBeInstanceOf(ChatResponseLimitError);
    expect(cancelled).toBe(true);
  });
  it('cancels a stalled reader promptly and reports the original cancellation',async()=>{
    const ctl=new AbortController();let cancelled=false;
    const response=new Response(new ReadableStream<Uint8Array>({cancel(){cancelled=true;}}));
    const reading=readChatText(response,100,ctl.signal);
    ctl.abort();
    await expect(reading).rejects.toMatchObject({name:'AbortError'});
    expect(cancelled).toBe(true);
  });
  it('rejects invalid UTF-8 instead of silently corrupting the JSON',async()=>{
    await expect(readChatText(new Response(Uint8Array.of(0xff)),1)).rejects.toThrow();
  });
});
