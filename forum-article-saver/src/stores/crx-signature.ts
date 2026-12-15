// CRX3 developer identity and proof validation, independent of store-key trust.
// Format: https://chromium.googlesource.com/chromium/src/+/main/components/crx_file/crx3.proto
const fail=():never=>{throw Error('Некорректная подпись или ID CRX3');};
type Bytes=Uint8Array<ArrayBuffer>;
type Field={number:number;bytes?:Bytes};
const MAX_HEADER=1024*1024,MAX_PACKAGE=128*1024*1024,MAX_PROOFS=16,MAX_KEY=64*1024;
function* fields(data:Bytes):Generator<Field>{
  let at=0;
  const varint=()=>{
    let value=0;
    for(let i=0;i<5;i++){
      const b=data[at++];if(b===undefined)return fail();
      value+=(b&127)*2**(7*i);
      if(!(b&128)){if(value>0xffffffff)return fail();return value;}
    }
    return fail();
  };
  const take=(size:number)=>{
    if(size<0||size>data.length-at)return fail();
    const result=data.subarray(at,at+size);at+=size;return result;
  };
  while(at<data.length){
    const tag=varint(),number=Math.floor(tag/8),wire=tag%8;
    if(!number)return fail();
    if(wire===2)yield {number,bytes:take(varint())};
    else{
      if(wire===0){
        let done=false;
        for(let i=0;i<10;i++){const b=data[at++];if(b===undefined)return fail();if(!(b&128)){done=true;break;}}
        if(!done)return fail();
      }else if(wire===1)take(8);
      else if(wire===5)take(4);
      else return fail();
      yield {number};
    }
  }
}
function singular(data:Bytes,number:number):Bytes{
  let result:Bytes|undefined;
  for(const field of fields(data))if(field.number===number){
    if(result||!field.bytes?.length)return fail();
    result=field.bytes;
  }
  return result??fail();
}
const extensionId=(data:Bytes)=>Array.from(data,b=>String.fromCharCode(97+(b>>4),97+(b&15))).join('');
// WebCrypto ECDSA takes fixed-width r||s; CRX3 carries DER INTEGERs.
function ecdsaRaw(der:Bytes):Bytes{
  if(der.length<8||der.length>72||der[0]!==0x30||der[1]!==der.length-2)return fail();
  let at=2;
  const raw=new Uint8Array(64);
  for(let i=0;i<2;i++){
    if(der[at++]!==2)return fail();
    const n=der[at++];if(n===undefined||n<1||n>33||at+n>der.length)return fail();
    let part=der.subarray(at,at+n);at+=n;
    if((part[0]!&128)||(n>1&&part[0]===0&&!(part[1]!&128)))return fail();
    if(part[0]===0)part=part.subarray(1);
    if(part.length>32)return fail();
    raw.set(part,i*32+32-part.length);
  }
  if(at!==der.length)return fail();
  return raw;
}
export async function verifyCrx3Identity(blob:Blob,expectedId:string,signal:AbortSignal){
  signal.throwIfAborted();
  if(!/^[a-p]{32}$/.test(expectedId)||blob.size<12||blob.size>MAX_PACKAGE)return fail();
  const pre=new Uint8Array(await blob.slice(0,12).arrayBuffer()),view=new DataView(pre.buffer);
  if(pre.length!==12||view.getUint32(0,true)!==0x34327243||view.getUint32(4,true)!==3)return fail();
  const size=view.getUint32(8,true);
  if(size===0||size>MAX_HEADER||12+size>=blob.size)return fail();
  const header=new Uint8Array(await blob.slice(12,12+size).arrayBuffer()),signed=singular(header,10000);
  const id=singular(signed,1);
  if(id.length!==16||extensionId(id)!==expectedId)return fail();
  const proofs:{key:Bytes;signature:Bytes;kind:2|3}[]=[];
  for(const f of fields(header))if(f.number===2||f.number===3){
    if(!f.bytes||proofs.length>=MAX_PROOFS)return fail();
    const key=singular(f.bytes,1),signature=singular(f.bytes,2);
    if(key.length>MAX_KEY||signature.length>MAX_KEY)return fail();
    proofs.push({key,signature,kind:f.number});
  }
  if(!proofs.length)return fail();
  const length=new Uint8Array(4);new DataView(length.buffer).setUint32(0,signed.length,true);
  const payload=await new Blob([new TextEncoder().encode('CRX3 SignedData\0'),length,signed,blob.slice(12+size)]).arrayBuffer();
  let matched=false;
  for(const {key,signature,kind} of proofs){
    signal.throwIfAborted();
    try{
      const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',key));
      const rsa=kind===2;
      const publicKey=await crypto.subtle.importKey('spki',key,rsa?{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'}:{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
      const valid=await crypto.subtle.verify(rsa?{name:'RSASSA-PKCS1-v1_5'}:{name:'ECDSA',hash:'SHA-256'},publicKey,rsa?signature:ecdsaRaw(signature),payload);
      if(!valid)return fail();
      if(extensionId(digest.subarray(0,16))===expectedId)matched=true;
    }catch{signal.throwIfAborted();return fail();}
  }
  signal.throwIfAborted();
  if(!matched)return fail();
}
