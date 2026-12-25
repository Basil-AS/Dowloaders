import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  session: { active: false, products: [] as { sku: string }[] },
  aliSession:{active:false,paused:false,lastError:null as string|null,products:[] as {id:string;source:'product'|'listing'}[]},
  wbSession:{active:false,products:[] as {id:string;source:'product'|'listing'}[]},
  extra:{} as Record<string,unknown>,
  setBadgeText: vi.fn(async (_args: { tabId?: number; text: string | null }) => {}),
  setBadgeBackgroundColor: vi.fn(async () => {}),
  setBadgeTextColor: vi.fn(async () => {}),
  setIcon: vi.fn(async () => {}),
  setTitle: vi.fn(async () => {}),
  query: vi.fn(async () => [{ id: 3, url: 'https://www.ozon.ru/product/item-123/' }, { id: 5, url: 'https://chatgpt.com/c/12345678' },{id:7,url:'https://aliexpress.ru/item/123456789.html'},{id:9,url:'https://www.wildberries.ru/catalog/123456789/detail.aspx'},{id:11,url:'https://vkusvill.ru/goods/tort-123/'}]),
  get: vi.fn(async (id: number) => ({ id, url: id===11?'https://vkusvill.ru/goods/tort-123/':id===9?'https://www.wildberries.ru/catalog/123456789/detail.aspx':id===7?'https://aliexpress.ru/item/123456789.html':id===5?'https://chatgpt.com/c/12345678':'https://www.ozon.ru/product/item-123/' })),
  onChanged: { addListener: vi.fn() },
  onRemoved: { addListener: vi.fn() },
  onUpdated: { addListener: vi.fn() },
  onActivated: { addListener: vi.fn() },
}));
vi.mock('wxt/browser', () => ({
  browser: {
    action: {
      setBadgeText: mocks.setBadgeText,
      setBadgeBackgroundColor: mocks.setBadgeBackgroundColor,
      setBadgeTextColor: mocks.setBadgeTextColor,
      setIcon: mocks.setIcon,
      setTitle: mocks.setTitle,
    },
    tabs: { query: mocks.query, get: mocks.get, onRemoved: mocks.onRemoved, onUpdated: mocks.onUpdated, onActivated: mocks.onActivated },
    storage: { onChanged: mocks.onChanged,local:{get:async()=>mocks.extra} },
  },
}));
vi.mock('./ozon-session', () => ({
  getOzonSummary: async () => ({ ...mocks.session, productCount:mocks.session.products.length,id: 'test' }),
}));
vi.mock('./recording-repository',async()=>{
  const {summarizeRecording}=await import('./recording-store');
  return {readRecordingSummary:async(key:string)=>{
    const value=key==='aliSession'?mocks.aliSession:key==='wbSession'?mocks.wbSession:mocks.extra[key];
    if(!value)return null;
    const item={id:'test',...value as object} as {id:string;products?:unknown[];sellers?:unknown[]};
    return {...summarizeRecording(item,0)!,totalProducts:item.products?.length??0,sellerCount:item.sellers?.length??0};
  }};
});
import { syncRecordingBadge, setBadge, setExportBadge, clearExportBadge, recordingFastCollections, recordingFullCollections, recordingSessions } from './badge';

describe('Firefox toolbar badge inheritance', () => {
  beforeEach(async () => {
    mocks.extra={};
    mocks.session.active = false;
    mocks.session.products = [];
    mocks.aliSession.active=false;mocks.aliSession.paused=false;mocks.aliSession.lastError=null;mocks.aliSession.products=[];
    mocks.wbSession.active=false;mocks.wbSession.products=[];
    await syncRecordingBadge();
    vi.clearAllMocks();
  });

  it('clears tab-specific checkmark with null and paints global captured-products count', async () => {
    await setBadge(3, '✓', '#2f7d32');
    mocks.session.active = true;
    mocks.session.products = [{ sku: '1' }, { sku: '2' }];
    await syncRecordingBadge(3);
    expect(mocks.setBadgeText).toHaveBeenCalledWith({ tabId: 3, text: null });
    expect(mocks.setBadgeText).not.toHaveBeenCalledWith({ tabId: 5, text: null });
    expect(mocks.setBadgeText).toHaveBeenCalledWith({ text: '2' });
    expect(mocks.setBadgeText).toHaveBeenCalledWith({ tabId: 3, text: '2' });
    expect(mocks.setBadgeText).not.toHaveBeenCalledWith({ tabId: 3, text: undefined });
  });

  it('counts both independent sessions and keeps each marketplace tab counter',async()=>{
    mocks.session.active=true;mocks.session.products=[{sku:'1'}];
    mocks.aliSession.active=true;mocks.aliSession.products=[{id:'100',source:'product'},{id:'200',source:'product'},{id:'300',source:'listing'}];
    await syncRecordingBadge(7);
    expect(mocks.setBadgeText).toHaveBeenCalledWith({text:'3'});
    expect(mocks.setBadgeText).toHaveBeenCalledWith({tabId:3,text:'1'});
    expect(mocks.setBadgeText).toHaveBeenCalledWith({tabId:7,text:'2'});
    mocks.aliSession.active=false;await syncRecordingBadge();
    expect(mocks.setBadgeText).toHaveBeenCalledWith({text:'1'});
  });
  it('preserves ChatGPT progress while starting/stopping either marketplace',async()=>{
    await setBadge(5,'25%','#0b7a6f');
    mocks.session.active=true;mocks.session.products=[{sku:'1'}];
    await syncRecordingBadge(3,'ozon');
    mocks.aliSession.active=true;mocks.aliSession.products=[{id:'100',source:'product'}];
    await syncRecordingBadge(7,'ali');
    await setBadge(5,'50%','#0b7a6f');
    mocks.session.active=false;await syncRecordingBadge(3,'ozon');
    mocks.aliSession.active=false;await syncRecordingBadge(7,'ali');
    const chat=mocks.setBadgeText.mock.calls.map(([args])=>args).filter(x=>x.tabId===5);
    expect(chat.map(x=>x.text)).toEqual(['25%','50%']);
  });
  it('counts WB verified products independently from Ali, Ozon and unrelated tab progress',async()=>{
    mocks.session.active=true;mocks.session.products=[{sku:'1'}];
    mocks.aliSession.active=true;mocks.aliSession.products=[{id:'100',source:'product'}];
    mocks.wbSession.active=true;mocks.wbSession.products=[{id:'200',source:'listing'},{id:'300',source:'product'},{id:'400',source:'product'}];
    await syncRecordingBadge(9,'wb');
    expect(mocks.setBadgeText).toHaveBeenCalledWith({text:'4'});
    expect(mocks.setBadgeText).toHaveBeenCalledWith({tabId:9,text:'2'});
    expect(mocks.setBadgeText).toHaveBeenCalledWith({tabId:7,text:'1'});
    expect(mocks.setBadgeText).not.toHaveBeenCalledWith({tabId:5,text:null});
  });
  it('updates colors even when the product count is unchanged',async()=>{
    mocks.aliSession.active=true;
    await syncRecordingBadge();
    expect(mocks.setBadgeBackgroundColor).toHaveBeenCalledWith({tabId:7,color:'#0b7a6f'});
    mocks.aliSession.paused=true;await syncRecordingBadge();
    expect(mocks.setBadgeBackgroundColor).toHaveBeenCalledWith({tabId:7,color:'#c47c15'});
    mocks.aliSession.paused=false;mocks.aliSession.lastError='failed';await syncRecordingBadge();
    expect(mocks.setBadgeBackgroundColor).toHaveBeenCalledWith({tabId:7,color:'#b3261e'});
  });
  it('export owns its badge until released, even on a recording tab',async()=>{
    mocks.session.active=true;await syncRecordingBadge();
    await setExportBadge(3,'run-one','25%','#0b7a6f');
    mocks.session.products=[{sku:'1'}];await syncRecordingBadge();
    await setBadge(3,'✓','#2f7d32');
    expect(mocks.setBadgeText.mock.calls.filter(([a])=>a.tabId===3).at(-1)?.[0].text).toBe('25%');
    await clearExportBadge(3,'stale-run');
    expect(mocks.setBadgeText.mock.calls.filter(([a])=>a.tabId===3).at(-1)?.[0].text).toBe('25%');
    await clearExportBadge(3,'run-one');
    expect(mocks.setBadgeText.mock.calls.filter(([a])=>a.tabId===3).at(-1)?.[0].text).toBe('1');
  });
  it('removes tab overrides when recording stops', async () => {
    mocks.session.active = true;
    mocks.session.products = [{ sku: '1' }];
    await syncRecordingBadge(3);
    mocks.setBadgeText.mockClear();
    mocks.session.active = false;
    await syncRecordingBadge();
    expect(mocks.setBadgeText).toHaveBeenCalledWith({ text: '' });
    expect(mocks.setBadgeText).toHaveBeenCalledWith({ tabId: 3, text: null });
    expect(mocks.setBadgeText).not.toHaveBeenCalledWith({ tabId: 5, text: null });
  });
});

it('counts additional stores in the same badge without counting listing-only candidates',async()=>{
  mocks.extra={};mocks.session.active=false;mocks.aliSession.active=false;mocks.wbSession.active=false;
  await syncRecordingBadge();vi.clearAllMocks();
  mocks.extra={'uaeSession:vkusvill':{active:true,paused:false,products:[{source:'listing'},{source:'product'},{source:'product'}],tasks:[]}};
  await syncRecordingBadge();
  expect(mocks.setBadgeText).toHaveBeenCalledWith({text:'2'});
  expect(mocks.setBadgeText).toHaveBeenCalledWith({tabId:11,text:'2'});
  mocks.extra={};await syncRecordingBadge();
  expect(mocks.setBadgeText).toHaveBeenCalledWith({tabId:11,text:null});
});

it('exposes an inactive fast collection independently of the full recording selected for the badge',async()=>{
  mocks.session.active=true;mocks.session.products=[{sku:'1'}];
  mocks.extra={'fastListing:ozon':{id:'fast-example',active:false,paused:false,rows:[{key:'one'},{key:'two'}]}};
  await syncRecordingBadge();
  expect(recordingSessions().ozon?.active).toBe(true);
  expect(recordingSessions().ozon?.mode).toBeUndefined();
  expect(recordingFastCollections().ozon).toMatchObject({id:'fast-example',mode:'listing_only',count:2,active:false});
  mocks.extra={};await syncRecordingBadge();
  expect(recordingFastCollections().ozon).toBeUndefined();
  mocks.session.active=false;await syncRecordingBadge();
});

it('keeps full collection metadata available while a fast recording owns the toolbar',async()=>{
  mocks.session.active=false;mocks.session.products=[{sku:'1'}];
  mocks.extra={'fastListing:ozon':{id:'fast-example',active:true,paused:false,rows:[{key:'one'}]}};
  await syncRecordingBadge();
  expect(recordingSessions().ozon?.mode).toBe('listing_only');
  expect(recordingFullCollections().ozon).toMatchObject({id:'test',mode:'full',products:1,sellers:0,active:false});
  expect(recordingFastCollections().ozon).toMatchObject({id:'fast-example',count:1});
  mocks.extra={};mocks.session.products=[];await syncRecordingBadge();
});

it('switches toolbar icon between supported sites, unsupported pages, and live recording states', async () => {
  const { syncTabToolbar } = await import('./badge');
  mocks.setIcon.mockClear();
  mocks.setTitle.mockClear();
  await syncTabToolbar(42, 'https://example.com/blog');
  expect(mocks.setIcon).toHaveBeenCalledWith({
    tabId: 42,
    path: { 16: 'icons/idle-16.png', 32: 'icons/idle-32.png', 48: 'icons/idle-48.png' },
  });
  expect(mocks.setTitle).toHaveBeenCalledWith({ tabId: 42, title: 'Forum & Article Saver' });

  await syncTabToolbar(42, 'https://habr.com/ru/articles/123456/');
  expect(mocks.setIcon).toHaveBeenCalledWith({
    tabId: 42,
    path: { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png' },
  });
  expect(mocks.setTitle).toHaveBeenCalledWith({ tabId: 42, title: 'Forum & Article Saver · Habr' });

  mocks.aliSession.active = true;
  mocks.aliSession.paused = false;
  mocks.aliSession.lastError = null;
  await syncRecordingBadge(7, 'ali');
  expect(mocks.setBadgeText).toHaveBeenCalledWith({ text: '' });
  expect(mocks.setBadgeText).toHaveBeenCalledWith({ tabId: 7, text: '' });

  mocks.aliSession.paused = true;
  await syncRecordingBadge(7, 'ali');
  expect(mocks.setIcon).toHaveBeenCalledWith({
    tabId: 7,
    path: { 16: 'icons/paused-16.png', 32: 'icons/paused-32.png', 48: 'icons/paused-48.png' },
  });
  mocks.aliSession.paused = false;
  mocks.aliSession.lastError = 'rate_limit';
  await syncRecordingBadge(7, 'ali');
  expect(mocks.setBadgeText).toHaveBeenCalledWith({ tabId: 7, text: '!' });
  expect(mocks.setIcon).toHaveBeenCalledWith({
    tabId: 7,
    path: { 16: 'icons/error-16.png', 32: 'icons/error-32.png', 48: 'icons/error-48.png' },
  });
  mocks.aliSession.active = false;
  mocks.aliSession.lastError = null;
  await syncRecordingBadge();
});

