// @vitest-environment node
import {describe,it,expect,vi} from 'vitest';

const mocks=vi.hoisted(()=>({ozon:vi.fn(async(_id:string,format:'md'|'json',_ru:boolean)=>format==='json'?({data:new Blob(['{"products":[]}']),name:'Ozon - Product - 1.json'}):({data:new Blob(['# Ozon\n\n## Products\n\n~~~json\n{"sku":"1"}\n~~~\n']),name:'Ozon - Product - 1.md',countManifest:{primary:{key:'products' as const,expected:1,written:1},arrays:[],status:'stopped',scope:'market:ozon',revision:7}}))}));
vi.mock('./ozon-recording-export',()=>({preparePagedOzonRecording:mocks.ozon}));
import {prepareFullRecording,requireRecording} from './full-recording-export';

it('rejects missing and replaced recordings without selecting another snapshot',()=>{
  const value={id:'fixture',products:[]};
  expect(requireRecording(value,'fixture')).toBe(value);
  expect(()=>requireRecording(null,'fixture')).toThrow('RECORDING_STORAGE_EXPORT_CHANGED');
  expect(()=>requireRecording(value,'other')).toThrow('RECORDING_STORAGE_EXPORT_CHANGED');
});

describe('full recording format dispatch',()=>{
  it('converts an Ozon TXT selection into plain text and keeps its verified counts',async()=>{
    const result=await prepareFullRecording('ozon','fixture','txt',true);
    expect(mocks.ozon).toHaveBeenLastCalledWith('fixture','md',true);
    expect(result.name).toBe('Ozon - Product - 1.txt');
    expect(result.data).toBeInstanceOf(Blob);
    expect((result.data as Blob).type).toBe('text/plain;charset=utf-8');
    expect(await (result.data as Blob).text()).toBe('Ozon\n\nProducts\n\n{"sku":"1"}\n');
    expect(result.countManifest).toMatchObject({primary:{expected:1,written:1},scope:'market:ozon',revision:7});
  });
  it('keeps Markdown and JSON on their native serializer paths',async()=>{
    const markdown=await prepareFullRecording('ozon','fixture','md',false);
    const json=await prepareFullRecording('ozon','fixture','json',false);
    expect(markdown.name.endsWith('.md')).toBe(true);
    expect(json.name.endsWith('.json')).toBe(true);
    expect(mocks.ozon).toHaveBeenLastCalledWith('fixture','json',false);
  });
});
