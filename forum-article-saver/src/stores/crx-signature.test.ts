// @vitest-environment node
import {describe,it,expect} from 'vitest';
import {verifyCrx3Identity} from './crx-signature';
import {fixtureCrx} from './browser-package-fixture.mjs';

const signal=()=>new AbortController().signal;
describe('CRX3 cryptographic developer identity',()=>{
  it.each(['rsa','ecdsa'] as const)('verifies %s and rejects changed archive bytes or a different requested ID',async(kind)=>{
    const {blob,id,archiveOffset}=await fixtureCrx(kind);
    await expect(verifyCrx3Identity(blob,id,signal())).resolves.toBeUndefined();
    const other=(id[0]==='a'?'b':'a')+id.slice(1);
    await expect(verifyCrx3Identity(blob,other,signal())).rejects.toThrow('CRX3');
    const changed=new Blob([blob.slice(0,archiveOffset+4),new Uint8Array([0xff]),blob.slice(archiveOffset+5)]);
    await expect(verifyCrx3Identity(changed,id,signal())).rejects.toThrow('CRX3');
  });
  it('rejects bogus headers, missing proofs, truncation and cancellation',async()=>{
    const {blob,id}=await fixtureCrx('ecdsa');
    await expect(verifyCrx3Identity(new Blob([new Uint8Array([67,114,50,52,3,0,0,0,1,0,0,0,1]),blob]),id,signal())).rejects.toThrow('CRX3');
    await expect(verifyCrx3Identity(blob.slice(0,30),id,signal())).rejects.toThrow('CRX3');
    const aborted=new AbortController();aborted.abort();
    await expect(verifyCrx3Identity(blob,id,aborted.signal)).rejects.toMatchObject({name:'AbortError'});
  });
});
