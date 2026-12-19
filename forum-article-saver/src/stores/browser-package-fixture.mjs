// Synthetic WebExtension archives with ephemeral developer keys, never store keys.
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {storedZip} from '../../vendor/rustore-downloader/client.js';

export function fixtureExtensionZip(){
  return storedZip([{name:'manifest.json',blob:new Blob([JSON.stringify({manifest_version:3,name:'Example extension',version:'1.2.3',description:'Offline regression fixture'})])}]);
}
const v=n=>n<128?[n]:[(n&127)|128,...v(n>>>7)];
const field=(n,bytes)=>Buffer.concat([Buffer.from([...v(n*8+2),...v(bytes.length)]),bytes]);
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b;};
export async function fixtureCrx(algorithm='rsa'){
  const zip=Buffer.from(await (await fixtureExtensionZip()).arrayBuffer());
  const {publicKey,privateKey}=algorithm==='rsa'?generateKeyPairSync('rsa',{modulusLength:2048}):generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const key=publicKey.export({format:'der',type:'spki'});
  const rawId=createHash('sha256').update(key).digest().subarray(0,16);
  const id=Array.from(rawId,b=>String.fromCharCode(97+(b>>4),97+(b&15))).join('');
  const signed=field(1,rawId);
  const signature=sign('sha256',Buffer.concat([Buffer.from('CRX3 SignedData\0'),u32(signed.length),signed,zip]),privateKey);
  const proof=Buffer.concat([field(1,key),field(2,signature)]);
  const header=Buffer.concat([field(algorithm==='rsa'?2:3,proof),field(10000,signed)]);
  const blob=new Blob([Buffer.from('Cr24'),u32(3),u32(header.length),header,zip]);
  return {blob,id,archiveOffset:12+header.length};
}
