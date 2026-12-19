import {h,render} from 'preact';
import {act} from 'preact/test-utils';
import {describe,it,expect,vi,beforeEach} from 'vitest';
const mock=vi.hoisted(()=>({prepare:vi.fn(),deliver:vi.fn(),label:vi.fn(()=> 'Delivered')}));
vi.mock('../core/full-recording-export',()=>({prepareFullRecording:mock.prepare}));
vi.mock('../core/export-delivery',()=>({deliverExport:mock.deliver,deliveryLabel:mock.label}));
import {useMarketDownload} from './use-market-download';
import {collectionExportErrorLabel} from './collection-export-status';

describe('shared popup recording download',()=>{
  beforeEach(()=>{vi.clearAllMocks();mock.deliver.mockResolvedValue({manualDownload:false});});
  it.each(['ozon','ali','wb','ggsel'] as const)('uses an exact %s recording ID and suppresses duplicate requests during preparation',async market=>{
    const root=document.createElement('div'),status=vi.fn();
    let controls!:ReturnType<typeof useMarketDownload>,resolve!:(value:{data:string;name:string;countManifest?:{primary:{key:string;expected:number;written:number};arrays:Array<{key:string;expected:number;written:number}>;status:'paused'|'running'|'stopped';scope:string;revision:number}})=>void;
    mock.prepare.mockImplementation(()=>new Promise(r=>{resolve=r;}));
    function View(){controls=useMarketDownload(market,'json',true,status);return h('div',null,String(controls.exporting));}
    try{
      await act(async()=>{render(h(View,{}),root);});
      let work!:Promise<void>;
      await act(async()=>{work=controls.downloadRecording('fixture-id');void controls.downloadRecording('another-id');});
      expect(root.textContent).toBe('true');
      expect(mock.prepare).toHaveBeenCalledExactlyOnceWith(market,'fixture-id','json',true);
      expect(mock.deliver).not.toHaveBeenCalled();
      await act(async()=>{resolve({data:'{}',name:'example.json',countManifest:{primary:{key:'products',expected:2,written:2},arrays:[],status:'stopped',scope:'market:ozon',revision:4}});await work;});
      expect(mock.deliver).toHaveBeenCalledExactlyOnceWith('{}','example.json','json');
      expect(root.textContent).toBe('false');expect(status).toHaveBeenLastCalledWith('Delivered · В файле: 2 товара');
    }finally{render(null,root);}
  });
  it('does not deliver a failed revision; releases the lock and keeps a direct page export separate',async()=>{
    const root=document.createElement('div'),status=vi.fn();
    let controls!:ReturnType<typeof useMarketDownload>;
    function View(){controls=useMarketDownload('ozon','md',false,status);return h('div',null,String(controls.exporting));}
    mock.prepare.mockRejectedValueOnce(Error('OZON_STORAGE_EXPORT_CHANGED'));
    try{
      await act(async()=>{render(h(View,{}),root);});
      await act(async()=>{await controls.downloadRecording('old');});
      expect(mock.deliver).not.toHaveBeenCalled();expect(status).toHaveBeenLastCalledWith('Recording changed. Pause capture and retry.');
      expect(root.textContent).toBe('false');
      const page=vi.fn(async()=>({data:'Example',name:'page.md'}));
      await act(async()=>{await controls.downloadPage(page);});
      expect(mock.prepare).toHaveBeenCalledTimes(1);expect(page).toHaveBeenCalledTimes(1);
      expect(mock.deliver).toHaveBeenCalledExactlyOnceWith('Example','page.md','md');
    }finally{render(null,root);}
  });
  it('uses the same localized error codes for both popup and workspace',()=>{
    for(const code of ['RECORDING_STORAGE_EXPORT_CHANGED','OZON_STORAGE_EXPORT_CHANGED','RECORDING_CHANGED'])
      expect(collectionExportErrorLabel(Error(code),true)).toBe('Запись изменилась. Приостановите сбор и повторите.');
    expect(collectionExportErrorLabel(Error('EMPTY_RECORDING'),false)).toBe('No recorded data.');
    expect(collectionExportErrorLabel(Error('internal fixture'),false)).toBe('Could not prepare file. Retry.');
  });
});
