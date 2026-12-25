import {assertRecordingTarget} from './recording-control-target';
import {authorizeRuntimeMessage,parseRuntimeMessage} from './runtime-rpc';
import { ozonRepository } from './ozon-repository';
import { claimable, claimOzonJob, ownsOzonClaim } from './ozon-queue-model';
import {activateFullMode} from './commerce-mode';
import { isPriceHelperTab,boundedRead } from './price-helper-tabs';
import {renderOzonDetails} from './ozon-rendered';
import {mergeOzonProduct} from './ozon';
import {drainBoundedQueue,PacedStartGate,withMarketRequest} from './marketplace-queue';
import {admitOzonCandidates,attachOzonSource,detachOzonSource,queueOzonEnrichment,listingJobKey,type OzonListingJob as ListingJob} from './ozon-queue-model';
import { androidRuntime } from './platform-runtime';
import { collectionMode,mergeMobileOzon,type OzonMobileCandidate,type QueueMode } from './mobile-queue';
import { controlDiagnostic, logDiagnostic } from './diagnostics';
import { withWork } from './active-work';
import { browser } from 'wxt/browser';
import { isOzonUrl, ozonSku, type OzonProduct, type OzonSeller } from './ozon';
import { isEligibleOzonListingPath, ozonListingType, safeOzonListingUrl, type OzonListingCandidate } from './ozon-listing';
import {changeOzonListing,upsertOzonProduct,recordingScope,authorizedListingTab,admittedProduct,type RecordingScope} from './ozon-session-model';
import { DEFAULT_SETTINGS, loadSettings, watchSettings } from './settings';
import type { OzonOptions } from './types';
export { upsertOzonProduct } from './ozon-session-model';
import { fetchOzonListingTab, readOzonSellerTab, readOzonTab, watchOzonListingTab } from './pipeline';

export interface OzonSession {
  id: string;
  active: boolean;
  startedAt: string;
  stoppedAt: string | null;
  products: OzonProduct[];
  /** Public merchant profiles captured from opened Ozon seller pages. */
  sellers?: OzonSeller[];
  lastError: string | null;
  /** Backward compatible: earlier recordings have no listingEnabled property. */
  listingEnabled?: boolean;
  recordingScope?:RecordingScope;
  /** Runtime tab IDs are local control state, never exported. */
  listingSourceTabIds?:number[];
  mobileMode?:QueueMode;
  mobileCandidates?:OzonMobileCandidate[];
  paused?:boolean;
  listingQueue?:ListingJob[];
  listingFailedSkus?:string[];
  /** One explicit rescan may retry legacy or known-deferred product records. */
  listingRetrySkus?:string[];
  listingGeneration?:number;
  listingStats?: { attempted: number; added: number; failed: number; discovered?: number; queued?: number; foundResults?: boolean; phase?: 'waiting' | 'scanning' | 'collecting' | 'paused' | 'limit'; admissionLimited?:boolean; lastError?: string };
}

export const getOzonSession = () => ozonRepository.read();
export const getOzonSummary = () => ozonRepository.summary();

/** Settings live in sync storage; imported values are clamped by sanitizeSettings. */
export function installOzonRecording(refreshBadge: (tabId?: number) => Promise<void>) {
  // Avoid repeated sync-storage reads for every worker claim and candidate batch.
  let options=DEFAULT_SETTINGS.ozon,settingsChanged=false;
  watchSettings(s=>{settingsChanged=true;options=s.ozon;});
  const optionsReady=loadSettings().then(s=>{if(!settingsChanged)options=s.ozon;},()=>{});
  const ozonOptions=async():Promise<OzonOptions>=>{await optionsReady;return options;};
  const documentEpoch=new Map<number,number>();
  let writeQueue: Promise<unknown> = Promise.resolve();
  let stopping = false;
  const jobs = new Map<string, Promise<void>>();
  const watchedListings = new Map<number, string>();
  const scanStates = new Map<number,string>();
  const inFlight=new Set<string>(),startGate=new PacedStartGate();
  let drainingJob: Promise<void> | null = null;
  let consecutiveFailures=0,adaptiveLimit=4,successfulReads=0;
  const blockKey='priceBlock:Ozon';
  const outstanding=(s:OzonSession)=>s.listingQueue??[];
  const generation=(s:OzonSession)=>s.listingGeneration??0;
  const sameRun=(s:OzonSession|null,id:string,g:number):s is OzonSession=>!!s?.active&&!s.paused&&!!s.listingEnabled&&s.id===id&&generation(s)===g;
  const stats=(s:OzonSession,patch:Partial<NonNullable<OzonSession['listingStats']>>)=>({attempted:0,added:0,failed:0,...s.listingStats,...patch});
  const blockedUntil=async()=>Number((await browser.storage.local.get(blockKey))[blockKey])||0;
  const updateListingProgress = (id: string, patch: Partial<NonNullable<OzonSession['listingStats']>>) => serialize(async () => {
    const s = await getOzonSession();
    if (!s?.active || s.paused || !s.listingEnabled || s.id !== id) return;
    // Derive progress from the latest persisted queue, not a snapshot taken
    // before another tab appended candidates or a worker completed.
    if(patch.discovered!==undefined)patch={...patch,discovered:Math.max(s.listingStats?.discovered??0,patch.discovered)};
    if(patch.phase==='collecting'||patch.phase==='waiting'){
      const guided=s.mobileMode==='guided'&&await androidRuntime();
      patch={...patch,phase:!guided&&outstanding(s).some(t=>t.tabId>=0)?'collecting':'waiting',queued:s.mobileCandidates?.length??outstanding(s).length};
    }
    const previous = s.listingStats;
    if (previous && Object.entries(patch).every(([key, value]) => previous[key as keyof typeof previous] === value)) return;
    await write(s,{ ...s, listingStats: { attempted: 0, added: 0, failed: 0, ...previous, ...patch } });
  });

  const serialize = <T>(fn: () => Promise<T>): Promise<T> => {
    const job = writeQueue.then(fn);
    writeQueue = job.catch(() => {});
    return job;
  };
  const owner=crypto.randomUUID();
  const wake='ozon-listing-lease-v1';
  const write = async (before: OzonSession|null, next: OzonSession|null,notify=true) => {
    const {summary}=await ozonRepository.commit(before,next);
    // Notification is expendable. Failing to publish it must not undo an acknowledged IDB commit.
    if(notify)await browser.storage.local.set({ozonStateV4:summary}).catch(()=>{
      void logDiagnostic({site:'Ozon',stage:'queue-result',code:'STORAGE_ERROR'});
    });
  };
  const writeListingLease=async(before:OzonSession,task:ListingJob,lease:ListingJob['lease'])=>{
    // Lease-only changes are addressed by SKU in IndexedDB. They do not alter
    // the UI summary, so skip the cross-context storage notification.
    await ozonRepository.patchListingLease(before,task,lease);
  };
  const put = (id: string, product: OzonProduct, tabId?: number, expectedGeneration?:number) => serialize(async () => {
    const s = await getOzonSession();
    if (!s?.active || s.paused || s.id !== id || (expectedGeneration!==undefined&&generation(s)!==expectedGeneration) || (product.captureSource?.kind === 'listing' && !s.listingEnabled)) return false;
    // In listing mode an opened unrelated product must never enter the export.
    // Enrich only SKUs actually admitted from primary result widgets.
    if(recordingScope(s)==='listing'){
      if(!admittedProduct(s,product.sku))return false;
      const old=s.products.find(p=>p.sku===product.sku);
      const queued=outstanding(s).find(t=>t.sku===product.sku);
      const mobile=s.mobileCandidates?.find(t=>t.sku===product.sku);
      const source=queued?.listingUrl??mobile?.listingUrl;
      const type=ozonListingType(source);
      if(!queued&&!mobile&&old?.captureSource?.kind!=='listing')return false;
      product={...product,captureSource:old?.captureSource??(source&&type?{kind:'listing',listingType:type,listingUrl:source,position:queued?.position??mobile?.position??1,observedAt:new Date().toISOString(),sessionId:s.id,page:Number(new URL(source).searchParams.get('page'))||null,passId:queued?.passId??mobile?.passId}:undefined)};
    }
    const products = upsertOzonProduct(s.products, product);
    const mobileCandidates=s.mobileCandidates?.filter(c=>c.sku!==product.sku);
    const listingQueue=outstanding(s).filter(job=>job.sku!==product.sku);
    const listingFailedSkus=(s.listingFailedSkus??[]).filter(sku=>sku!==product.sku);
    const listingRetrySkus=(s.listingRetrySkus??[]).filter(sku=>sku!==product.sku);
    const lastError=s.listingEnabled?null:s.lastError;
    if (products !== s.products || s.lastError !== lastError || mobileCandidates?.length!==s.mobileCandidates?.length || listingQueue.length!==outstanding(s).length || listingFailedSkus.length!==(s.listingFailedSkus??[]).length || listingRetrySkus.length!==(s.listingRetrySkus??[]).length) {
      const wasAdded = products.length > s.products.length && product.captureSource?.kind === 'listing';
      const listingStats = wasAdded
        ? { ...s.listingStats, attempted: s.listingStats?.attempted ?? 0, added: (s.listingStats?.added ?? 0) + 1, failed: s.listingStats?.failed ?? 0 }
        : s.listingStats;
      await write(s,{...s,products,mobileCandidates,listingQueue,listingFailedSkus,listingRetrySkus,listingStats:{attempted:0,added:0,failed:0,...listingStats,queued:mobileCandidates?.length??listingQueue.length},lastError});
      void refreshBadge(tabId).catch(() => {});
    }
    return true;
  });
  const putSeller = (id: string, seller: OzonSeller,expectedGeneration?:number): Promise<void> => serialize(async () => {
    const s = await getOzonSession();
    if (!s?.active || s.paused || s.id !== id || !seller.url || (expectedGeneration!==undefined&&generation(s)!==expectedGeneration)) return;
    const before = s.sellers ?? [];
    const index = before.findIndex(x => x.url === seller.url || (x.sellerId && seller.sellerId && x.sellerId === seller.sellerId));
    const next = index < 0 ? [...before,seller] : before.map((x,i) => i === index ? {
      ...x, ...Object.fromEntries(Object.entries(seller).filter(([,v]) => v !== null && v !== undefined && v !== '')),
    } as OzonSeller : x);
    if (JSON.stringify(next) !== JSON.stringify(before)) await write(s,{ ...s, sellers: next });
  });
  const fail = (id: string, error: unknown) => serialize(async () => {
    const s = await getOzonSession();
    if (s?.active && !s.paused && s.id === id) await write(s,{ ...s, lastError: String(error).slice(0, 400) });
  });

  const clearTransient=()=>{scanStates.clear();watchedListings.clear();};
  const resetPacing=()=>{consecutiveFailures=0;adaptiveLimit=4;successfulReads=0;};
  const pauseRun=(id:string,g:number,reason:string)=>serialize(async()=>{
    const s=await getOzonSession();if(!sameRun(s,id,g))return;
    await write(s,{...s,paused:true,listingGeneration:g+1,lastError:reason,listingStats:stats(s,{phase:'paused',queued:outstanding(s).length,lastError:reason})});
  });
  const detach=(job:ListingJob,g:number)=>serialize(async()=>{
    const s=await getOzonSession();if(!sameRun(s,job.sessionId,g))return;
    const queue=outstanding(s).map(item=>item.sku===job.sku&&item.tabId===job.tabId&&item.listingUrl===job.listingUrl?{...item,tabId:-1}:item);
    await write(s,{...s,listingQueue:queue,listingStats:stats(s,{queued:queue.length})});
    // Another already-open compatible listing may be able to resume this job.
    void scanOpenListings().catch(()=>{});
  });
  async function drainListing(){
    const initial=await getOzonSession();if(!initial?.active||initial.paused||!initial.listingEnabled)return;
    const id=initial.id,g=generation(initial),mobile=await androidRuntime();
    if(collectionMode(mobile,initial.mobileMode)==='guided')return;
    let halted=false;
    const running=()=>!stopping&&!halted;
    const matches=(s:OzonSession,job:ListingJob)=>outstanding(s).some(t=>ownsOzonClaim(t,job,g,Date.now()));
    const bound=(s:OzonSession,job:ListingJob)=>outstanding(s).some(t=>ownsOzonClaim(t,job,g,Date.now())&&t.tabId===job.tabId);
    const stillCurrent=async(job:ListingJob)=>{
      const s=await getOzonSession();if(!running()||!sameRun(s,id,g)||!bound(s,job)||collectionMode(mobile,s.mobileMode)==='guided')return false;
      const tab=await browser.tabs.get(job.tabId).catch(()=>undefined);
      if(!tab?.url||tab.discarded||tab.status==='loading'||!safeOzonListingUrl(tab.url)||new URL(tab.url).origin!==new URL(job.listingUrl).origin){await detach(job,g);return false;}
      if(await blockedUntil()>Date.now()){halted=true;await pauseRun(id,g,'MARKETPLACE_COOLDOWN');return false;}
      const latest=await getOzonSession();return running()&&sameRun(latest,id,g)&&bound(latest,job);
    };
    try{
      await drainBoundedQueue<ListingJob>({
        allowed:running,
        limit:async()=>mobile?1:Math.min(adaptiveLimit,(await ozonOptions()).listingConcurrency??2),
        next:()=>serialize(async()=>{
          const s=await getOzonSession();if(!sameRun(s,id,g)||collectionMode(mobile,s.mobileMode)==='guided')return;
          const item=outstanding(s).find(t=>claimable(t,g,Date.now())&&!inFlight.has(listingJobKey(t)));
          if(!item)return;
          const claimed=claimOzonJob(item,g,owner,Date.now());
          await writeListingLease(s,item,claimed.lease);
          inFlight.add(listingJobKey(claimed));
          return claimed;
        }),
        work:async job=>{
          let started=Date.now();
          try{
            await withMarketRequest('Ozon',false,async()=>{
              const config=await ozonOptions();
              let result:Awaited<ReturnType<typeof fetchOzonListingTab>>|undefined;
              let requestEpoch=documentEpoch.get(job.tabId)??0;
              try{
                // The explicit enrichment pass already has a verified saved
                // HTML snapshot. Do not fetch it a second time before rendering.
                const saved=job.renderDetails?await ozonRepository.product(job.sku):undefined;
                result=saved&&await stillCurrent(job)?{product:saved}:job.renderDetails?undefined:await startGate.start(config.requestIntervalMs,()=>stillCurrent(job),()=>{
                  started=Date.now();
                  requestEpoch=documentEpoch.get(job.tabId)??0;
                  void logDiagnostic({site:'Ozon',stage:'request',code:'RUN',item:job.sku,tabId:job.tabId,taskId:id});
                  return withWork({site:'Ozon',tabId:job.tabId,kind:'product',item:job.sku,position:job.position},
                    ()=>boundedRead(fetchOzonListingTab(job.tabId,job.url),16000));
                });
              }catch(e){result={error:(e as Error).message??'MESSAGING'};}
              if(!result)return;
              // Save valid HTML immediately in the normal queue. Rendering is
              // slow and uses real browser tabs; it is strictly an explicit
              // second pass, never an automatic fallback for listing reads.
              if(result.product?.detailsStatus==='deferred'&&result.product.sku===job.sku){
                const initial=result.product;
                if(mobile){result={product:{...initial,enrichmentWarning:'ANDROID_OPEN_CARD_REQUIRED'}};}
                else if(!job.renderDetails){result={product:{...initial,enrichmentWarning:'DEFERRED_EXPLICIT_READ'}};}
                else if(await stillCurrent(job)){
                  const rendered=await renderOzonDetails(job.tabId,job.url,()=>stillCurrent(job),work=>startGate.start(config.requestIntervalMs,()=>stillCurrent(job),work));
                  if(rendered.status&&[401,403,429,503].includes(rendered.status))result=rendered;
                  else if(rendered.error==='CANCELLED')return;
                  else{
                    const product=rendered.product?.sku===job.sku?mergeOzonProduct(initial,rendered.product):initial;
                    result={product:{...product,...(product.detailsStatus!=='observed'?{enrichmentWarning:'LAZY_DETAILS_UNAVAILABLE' as const}: {})}};
                    if(product.detailsStatus!=='observed')void logDiagnostic({site:'Ozon',stage:'queue-result',code:'DETAILS_MISSING',item:job.sku,tabId:job.tabId,taskId:id});
                  }
                }else return;
              }
              const status=result.status??Number(result.error?.match(/\bHTTP\s*(401|403|429|503)\b/)?.[1]??0);
              const restricted=[401,403,429,503].includes(status);
              if(restricted)halted=true;
              const valid=!restricted&&result.product?.sku===job.sku;
              // A valid response can finish while the user changes catalogs.
              // Persist it using the original job, not the current tab URL.
              // An interrupted document read is reattached/retried, not failed.
              if(!valid&&!restricted){
                const tab=await browser.tabs.get(job.tabId).catch(()=>undefined);
                if(!tab?.url||tab.discarded||tab.status==='loading'||!safeOzonListingUrl(tab.url)||new URL(tab.url).origin!==new URL(job.listingUrl).origin||(documentEpoch.get(job.tabId)??0)!==requestEpoch){await detach(job,g);return;}
              }
              if(restricted){
                const retry=typeof result.retryAfterMs==='number'&&Number.isFinite(result.retryAfterMs)?Math.max(0,result.retryAfterMs):300000;
                await serialize(async()=>{const old=await blockedUntil();await browser.storage.local.set({[blockKey]:Math.max(old,Date.now()+Math.max(60000,retry))});});
              }
              let changed=false,applied=false;
              await serialize(async()=>{
                const s=await getOzonSession();if(!sameRun(s,id,g)||!matches(s,job)||(!restricted&&halted))return;
                applied=true;
                const attempted=(s.listingStats?.attempted??0)+1;
                if(valid){
                  consecutiveFailures=0;if(++successfulReads>=5){successfulReads=0;adaptiveLimit=Math.min(4,adaptiveLimit+1);}
                  const product:OzonProduct={...result!.product!,captureSource:s.products.find(p=>p.sku===job.sku)?.captureSource??{kind:'listing',listingType:job.listingType,listingUrl:job.listingUrl,position:job.position,observedAt:new Date().toISOString(),sessionId:id,page:Number(new URL(job.listingUrl).searchParams.get('page'))||null,passId:job.passId}};
                  const products=upsertOzonProduct(s.products,product),queue=outstanding(s).filter(t=>t.sku!==job.sku);
                  const mobileCandidates=s.mobileCandidates?.filter(t=>t.sku!==job.sku);
                  await write(s,{...s,products,mobileCandidates,listingQueue:queue,listingRetrySkus:(s.listingRetrySkus??[]).filter(sku=>sku!==job.sku),lastError:null,
                    listingStats:stats(s,{attempted,added:(s.listingStats?.added??0)+(products.length>s.products.length?1:0),queued:mobileCandidates?.length??queue.length,phase:queue.length?'collecting':'waiting'})});
                  changed=true;return;
                }
                consecutiveFailures++;successfulReads=0;adaptiveLimit=Math.max(1,adaptiveLimit-1);
                const reason=restricted?'Ozon ограничил запросы: сбор выдачи приостановлен':String(result?.error??'DETAILS_MISSING').slice(0,180);
                if(!restricted&&mobile){
                  halted=true;
                  const merged=mergeMobileOzon(s.mobileCandidates??[],outstanding(s),s.products.map(p=>p.sku));
                  await write(s,{...s,mobileMode:'guided',mobileCandidates:merged.candidates,listingQueue:[],listingGeneration:g+1,lastError:'ANDROID_FOREGROUND_REQUIRED',
                    listingStats:stats(s,{attempted,queued:merged.candidates.length,phase:'waiting'})});return;
                }
                const pause=restricted||consecutiveFailures>=config.failureLimit;
                if(pause)halted=true;
                const queue=restricted?outstanding(s):outstanding(s).filter(t=>t.sku!==job.sku);
                const failedSkus=restricted?(s.listingFailedSkus??[]):[...new Set([...(s.listingFailedSkus??[]),job.sku])].slice(-10000);
                await write(s,{...s,listingQueue:queue,listingFailedSkus:failedSkus,listingRetrySkus:restricted?s.listingRetrySkus:(s.listingRetrySkus??[]).filter(sku=>sku!==job.sku),paused:pause||s.paused,
                  listingGeneration:pause?g+1:s.listingGeneration,lastError:pause?reason:s.lastError,
                  listingStats:stats(s,{attempted,failed:(s.listingStats?.failed??0)+1,queued:queue.length,phase:pause?'paused':'collecting',lastError:reason})});
              });
              void logDiagnostic({site:'Ozon',stage:'queue-result',code:restricted?'BLOCKED':!applied?'CANCELLED':valid?'OK':'FAILED',item:job.sku,tabId:job.tabId,taskId:id,durationMs:Date.now()-started,...(status?{httpStatus:status}:{})});
              if(changed)void refreshBadge(job.tabId).catch(()=>{});
            });
           }finally{
            inFlight.delete(listingJobKey(job));
            // A navigation or cancelled transport may leave the job in the queue.
            await serialize(async()=>{
              const s=await getOzonSession();if(!sameRun(s,id,g)||!matches(s,job))return;
              const current=outstanding(s).find(t=>t.lease?.token===job.lease?.token);
              if(current)await writeListingLease(s,current,undefined);
            });
          }
        },
      });
    }finally{
      const s=await getOzonSession();
      if(sameRun(s,id,g)&&collectionMode(mobile,s.mobileMode)!=='guided')await updateListingProgress(s.id,{queued:outstanding(s).length,phase:outstanding(s).some(t=>t.tabId>=0)?'collecting':'waiting'});
    }
  }
  const startDrain=()=>{
    if(drainingJob||stopping)return;
    const task=drainListing();drainingJob=task;
    void task.then(async()=>{
      if(drainingJob===task)drainingJob=null;
      const s=await getOzonSession();
      if(s?.active&&!s.paused&&s.listingEnabled&&collectionMode(await androidRuntime(),s.mobileMode)!=='guided'){
        const pending=outstanding(s).filter(t=>t.tabId>=0);
        if(pending.some(t=>claimable(t,generation(s),Date.now())))startDrain();
        else if(pending.length){
          const when=Math.min(...pending.map(t=>t.lease!.expiresAt));
          await browser.alarms.create(wake,{when:Math.max(Date.now()+1000,when)});
        }else await browser.alarms.clear(wake);
      }else await browser.alarms.clear(wake);
    },async()=>{
      if(drainingJob===task)drainingJob=null;
      void logDiagnostic({site:'Ozon',stage:'queue-result',code:'STORAGE_ERROR'});
      const s=await getOzonSession();if(s?.active&&!s.paused&&s.listingEnabled)await pauseRun(s.id,generation(s),'STORAGE_ERROR');
    }).catch(()=>{});
  };

  const capture = async (tabId: number | undefined, force = false): Promise<void> => {
    if (tabId === undefined || isPriceHelperTab(tabId) || (stopping && !force)) return;
    const s = await getOzonSession();
    if (!s?.active || s.paused) return;
    const tab = await browser.tabs.get(tabId).catch(() => undefined);
    if (!tab?.url || tab.status === 'loading'||tab.discarded) return;
    const listingUrl = safeOzonListingUrl(tab.url);
    if (listingUrl) {
      if((s.listingEnabled||recordingScope(s)==='listing')&&!authorizedListingTab(s,tabId))return;
      // A store overview has unique public reputation facts that do not
      // appear in individual product documents. Capture it even when
      // automatic listing-product collection is turned off.
      if (ozonListingType(tab.url) === 'seller') {
        try {
          const seller = await withWork({site:'Ozon',tabId,kind:'store',item:''},()=>readOzonSellerTab(tabId));
          const current = await browser.tabs.get(tabId).catch(() => undefined);
          if (seller?.url && safeOzonListingUrl(current?.url ?? '') === listingUrl) await putSeller(s.id,seller,generation(s));
        } catch { /* Seller profile can be incomplete or unavailable. */ }
      }
      if (!s.listingEnabled) return;
      const key = s.id + ':' + listingUrl;
      try {
        if(watchedListings.get(tabId)!==key){
          if (!await watchOzonListingTab(tabId, s.id)) throw new Error('Ozon: listing unavailable');
          watchedListings.set(tabId, key);
        }
        await serialize(async()=>{
          const latest=await getOzonSession();if(!latest?.active||latest.paused||!latest.listingEnabled||latest.id!==s.id||generation(latest)!==generation(s)||!authorizedListingTab(latest,tabId))return;
          const old=outstanding(latest),queue=attachOzonSource(old,listingUrl,tabId);
          if(queue.some((item,i)=>item!==old[i]))await write(latest,{...latest,listingQueue:queue,listingStats:stats(latest,{queued:queue.length})});
        });
        startDrain();
      } catch (e) { void logDiagnostic({site:'Ozon',stage:'messaging',code:'MESSAGING',tabId,taskId:s.id});await fail(s.id, e).catch(() => {}); }
      return;
    }
    const sku = ozonSku(tab.url);
    if (!sku) return;
    if(!admittedProduct(s,sku))return;
    const key = s.id + ':' + tabId + ':' + sku;
    const pending = jobs.get(key);
    if (pending) return pending;
    const job = (async () => {
      try {
        const p = await withWork({site:'Ozon',tabId,kind:'product',item:sku},()=>readOzonTab(tabId,s.id));
        const current = await browser.tabs.get(tabId).catch(() => undefined);
        if (p?.sku === sku && ozonSku(current?.url) === sku){await put(s.id, p, tabId,generation(s));void logDiagnostic({site:'Ozon',stage:'capture',code:'OK',item:sku,tabId,taskId:s.id});}
        else if (ozonSku(current?.url) === sku){void logDiagnostic({site:'Ozon',stage:'capture',code:'DETAILS_MISSING',item:sku,tabId,taskId:s.id});await fail(s.id, 'Ozon: product ' + sku + ' not detected');}
        else void logDiagnostic({site:'Ozon',stage:'capture',code:'NAVIGATED',item:sku,tabId,taskId:s.id});
      } catch (e) { void logDiagnostic({site:'Ozon',stage:'messaging',code:'MESSAGING',item:sku,tabId,taskId:s.id});await fail(s.id, e).catch(() => {}); }
    })();
    jobs.set(key, job);
    try { await job; } finally { jobs.delete(key); }
  };
  const scanOpenListings = async () => {
    const s=await getOzonSession();if(!s?.active||s.paused||!s.listingEnabled)return;
    const tabs = await browser.tabs.query({});
    for (const tab of tabs) if (tab.id != null && !isPriceHelperTab(tab.id)&&!tab.discarded&&tab.status!=='loading'&&authorizedListingTab(s,tab.id) && (ozonListingType(tab.url) || isEligibleOzonListingPath(tab.url))) {
      void capture(tab.id, true).catch(() => {});
    }
  };
  const launch = (id: number) => void capture(id).catch(() => {});
  browser.tabs.onUpdated.addListener((id, change, tab) => {
    if(change.status==='loading')documentEpoch.set(id,(documentEpoch.get(id)??0)+1);
    if (change.url || change.status === 'loading') watchedListings.delete(id);
    // An unrelated page update must not open the recording database.
    // If the event has no URL, capture() still resolves the tab after permissions allow it.
    if ((!tab.url || isOzonUrl(tab.url)) && (change.status === 'complete' || (change.url && tab.status === 'complete'))) launch(id);
  });
  browser.tabs.onActivated.addListener(({ tabId }) => launch(tabId));
  browser.tabs.onRemoved.addListener(id => {
    documentEpoch.delete(id);
    watchedListings.delete(id);
    scanStates.delete(id);
    void serialize(async()=>{
      const s=await getOzonSession();if(!s?.active)return;
      const old=outstanding(s),queue=detachOzonSource(old,id);
      const ids=s.listingSourceTabIds?.filter(x=>x!==id);
      if(queue.some((item,i)=>item!==old[i])||ids?.length!==s.listingSourceTabIds?.length)await write(s,{...s,listingSourceTabIds:ids,listingQueue:queue,listingStats:stats(s,{queued:queue.length})});
    }).then(()=>scanOpenListings(),()=>{}).catch(()=>{});
  });
  // A fresh worker only resumes an opted-in recording. Expired claims are
  // reclaimed by token; a live foreign lease schedules one wake, never polling.
  browser.alarms.onAlarm.addListener(alarm=>{if(alarm.name===wake)startDrain();});
  void getOzonSummary().then(async summary=>{
    if(!summary)return;
    await browser.storage.local.set({ozonStateV4:summary}).catch(()=>{});
    if(summary.active&&!summary.paused&&summary.listingEnabled){
      await scanOpenListings();startDrain();
    }
  }).catch(()=>{});

  browser.runtime.onMessage.addListener((raw: unknown, sender, reply) => {
    const parsed=parseRuntimeMessage('ozonSession',raw);
    if(!parsed)return;
    if(!authorizeRuntimeMessage('ozonSession',parsed,sender,browser.runtime.getURL('/'),browser.runtime.id)){
      const type=(parsed as {type?:string}).type;
      reply(type==='fas/ozon-snapshot'?null:type==='fas/ozon-listing-scan-status'||type==='fas/ozon-listing-candidates'?{ok:false}:false);return;
    }
    const m = parsed as {
      type?: string; sessionId?: string; product?: OzonProduct; tabId?: number;
      replace?: boolean; enabled?: boolean; sourceUrl?: string;mobileMode?:QueueMode;
      candidates?: OzonListingCandidate[]; foundResults?: boolean; candidateCount?: number; hasCandidates?: boolean;
    };
    if (m.type === 'fas/ozon-snapshot') {
      if(sender.id!==browser.runtime.id||!sender.url?.startsWith(browser.runtime.getURL('/'))){reply(null);return;}
      void getOzonSession().then(reply,()=>reply(null));
      return true;
    }
    if (m.type === 'fas/ozon-health') {
      reply(true);
      return;
    }
    if (m.type === 'fas/ozon-observed') {
      const product = m.product;
      if (typeof m.sessionId!=='string' || !product || typeof product.sku!=='string'||typeof product.url!=='string'||product.url.length>2048|| sender.frameId !== 0 || !sender.tab || sender.tab.id==null || isPriceHelperTab(sender.tab.id) || ozonSku(sender.url) !== product.sku || ozonSku(product.url) !== product.sku) {
        reply(false); return;
      }
      void put(m.sessionId, product, sender.tab.id).then(reply, e => {
        void fail(m.sessionId!, e).catch(() => {}); reply(false);
      });
      return true;
    }
    if (m.type === 'fas/ozon-listing-scan-status') {
      const source = safeOzonListingUrl(sender.url ?? '');
      if (!source || source !== safeOzonListingUrl(m.sourceUrl ?? '') || sender.frameId !== 0 || sender.tab?.id==null || isPriceHelperTab(sender.tab.id)) { reply({ ok: false }); return; }
      void (async () => {
        const s = await getOzonSession();
        if (!s?.active || s.paused || !s.listingEnabled || s.id !== m.sessionId || !authorizedListingTab(s,sender.tab!.id!)) return { ok: false };
        const discovered = Math.max(s.listingStats?.discovered ?? 0, Math.min(10000, Math.max(0, Math.trunc(m.candidateCount ?? 0))));
        const guided = s.mobileMode==='guided' && await androidRuntime();
        const active = !guided && outstanding(s).some(t=>t.tabId>=0);
        const phase = active ? 'collecting' : 'waiting';
        const tabId = sender.tab!.id!;
        const state = [s.id, m.foundResults, m.candidateCount, m.hasCandidates].join(':');
        if (scanStates.get(tabId) !== state) {
          scanStates.set(tabId,state);
          void logDiagnostic({site:'Ozon',stage:'discover',taskId:s.id,tabId,discovered:m.candidateCount,
            code:!m.foundResults?'DETAILS_MISSING':m.hasCandidates?'RUN':'WAIT'});
        }
        await updateListingProgress(s.id, { discovered, foundResults: !!m.foundResults, phase,
          ...(!guided && {queued:outstanding(s).length}) });
        if (!guided) startDrain();
        return { ok: true };
      })().then(reply, () => reply({ ok: false }));
      return true;
    }
    if (m.type === 'fas/ozon-listing-candidates') {
      const source = safeOzonListingUrl(sender.url ?? '', true);
      if (!source || source !== safeOzonListingUrl(m.sourceUrl ?? '', true) || sender.frameId !== 0 || sender.tab?.id == null || isPriceHelperTab(sender.tab.id) || !Array.isArray(m.candidates)||m.candidates.length>512) {
        reply({ ok: false }); return;
      }
      const tabId = sender.tab.id;
      const kind = ozonListingType(source) ?? 'category';
      void (async () => {
        const s = await getOzonSession();
        if (!s?.active || s.paused || !s.listingEnabled || s.id !== m.sessionId || !authorizedListingTab(s,sender.tab!.id!)) return { ok: false };
        const tab = await browser.tabs.get(tabId).catch(() => undefined);
        // The sender document was already validated above. Navigation after
        // send must not discard observations from the preceding catalog.
        const transport=tab?.url&&!tab.discarded&&tab.status!=='loading'&&safeOzonListingUrl(tab.url, true)&&new URL(tab.url).origin===new URL(source).origin?tabId:-1;
        if(await androidRuntime()){
          // Persist candidates in both mobile modes before acknowledging the
          // content observer. Switching modes or process death cannot lose them.
          const guided=collectionMode(true,s.mobileMode)==='guided';
          const durable=await serialize(async()=>{
            const current=await getOzonSession();if(!current?.active||current.paused||!current.listingEnabled||current.id!==s.id||generation(current)!==generation(s)||!authorizedListingTab(current,tabId))return {ok:false,acceptedSkus:[] as string[]};
            const clean=m.candidates!.filter(c=>{try{return new URL(c.url).origin===new URL(source).origin;}catch{return false;}});
            const merged=mergeMobileOzon(current.mobileCandidates??[],clean.map(c=>({...c,listingUrl:source})),current.products.map(p=>p.sku));
            await write(current,{...current,mobileCandidates:merged.candidates,listingStats:{attempted:0,added:0,failed:0,...current.listingStats,queued:merged.candidates.length,discovered:Math.max(current.listingStats?.discovered??0,merged.candidates.length+current.products.length),phase:'waiting'}});
            return {ok:true,acceptedSkus:merged.acceptedSkus};
          });
          if(guided||!durable.ok)return durable;
        }
        const options=await ozonOptions();
        const accepted=await serialize(async()=>{
          const current=await getOzonSession();
          if(stopping||!current?.active||current.paused||!current.listingEnabled||current.id!==s.id||generation(current)!==generation(s)||!authorizedListingTab(current,tabId))return {ok:false,acceptedSkus:[] as string[]};
          const retry=new Set(current.listingRetrySkus??[]);
          const result=admitOzonCandidates({queue:outstanding(current),recorded:new Set(current.products.filter(p=>!retry.has(p.sku)).map(p=>p.sku)),failed:new Set(current.listingFailedSkus??[]),
            candidates:m.candidates!,sessionId:current.id,tabId:transport,source,limit:options.queueLimit,batch:512});
          const admissionLimited=result.queue.length>=options.queueLimit&&result.acceptedSkus.length<Math.min(m.candidates!.length,512);
          if(result.changed||admissionLimited!==!!current.listingStats?.admissionLimited)await write(current,{...current,listingQueue:result.queue,listingStats:stats(current,{
            admissionLimited,queued:result.queue.length,discovered:Math.max(current.listingStats?.discovered??0,new Set([...current.products.map(p=>p.sku),...result.queue.map(j=>j.sku),...(current.listingFailedSkus??[])]).size),phase:result.queue.some(t=>t.tabId>=0)?'collecting':'waiting'})});
          return {ok:true,acceptedSkus:result.acceptedSkus};
        });
        if(accepted.ok){startDrain();if(transport<0)void scanOpenListings().catch(()=>{});}
        return accepted;
      })().then(reply, e => reply({ ok: false, error: String(e) }));
      return true;
    }
    if (!['fas/ozon-start', 'fas/ozon-stop', 'fas/ozon-add', 'fas/ozon-clear', 'fas/ozon-queue-clear', 'fas/ozon-listing-mode', 'fas/ozon-listing-rescan','fas/ozon-listing-enrich','fas/ozon-mode','fas/ozon-resume','fas/ozon-pause'].includes(m.type ?? '')) return;
    if (sender.id!==browser.runtime.id||!sender.url?.startsWith(browser.runtime.getURL('/'))||
        (m.tabId!=null&&(!Number.isSafeInteger(m.tabId)||m.tabId<0))||
        (m.replace!=null&&typeof m.replace!=='boolean')||(m.enabled!=null&&typeof m.enabled!=='boolean')) { reply({ error: 'Forbidden' }); return; }
    const run = async () => {
      if (m.type === 'fas/ozon-start') {
        if (stopping) throw new Error('Recording is stopping');
        await serialize(async () => {
          const old = await getOzonSession();
          if (old?.active) return;
          if ((old?.products.length || old?.sellers?.length || old?.mobileCandidates?.length || old?.listingQueue?.length) && !m.replace) throw new Error('Previous recording contains saved data; export it or confirm replacement');
          clearTransient();resetPacing();
          await write(old,{
            id: crypto.randomUUID(), active: true, startedAt: new Date().toISOString(), stoppedAt: null,
            products: [], sellers: [], lastError: null, recordingScope:m.enabled?'listing':'cards',listingSourceTabIds:m.enabled&&typeof m.tabId==='number'?[m.tabId]:[],paused:false,listingQueue:[],listingFailedSkus:[],listingGeneration:0,listingEnabled: !!m.enabled,mobileMode:m.mobileMode==='auto'?'auto':'guided',
            listingStats: { attempted: 0, added: 0, failed: 0, discovered: 0, queued: 0, phase: m.enabled ? 'scanning' : 'paused' }, 
          });
        });
        await capture(m.tabId, true);
        await scanOpenListings();
        await refreshBadge(m.tabId).catch(() => {});
      }else if(m.type==='fas/ozon-mode'){
        await serialize(async()=>{const s=await getOzonSession();if(!s?.active)return;const mode=m.mobileMode==='auto'?'auto':'guided';
          const moved=mode==='guided'?mergeMobileOzon(s.mobileCandidates??[],outstanding(s),s.products.map(p=>p.sku)).candidates:s.mobileCandidates;
          await write(s,{...s,mobileMode:mode,mobileCandidates:moved,listingQueue:mode==='guided'?[]:outstanding(s),listingGeneration:generation(s)+1});});
        clearTransient();resetPacing();await capture(m.tabId,true);await scanOpenListings();startDrain();
      }else if(m.type==='fas/ozon-pause'){
        await serialize(async()=>{const s=await getOzonSession();if(s?.active&&!s.paused)await write(s,{...s,paused:true,listingGeneration:generation(s)+1,listingStats:stats(s,{phase:'paused'})});});
        clearTransient();await refreshBadge(m.tabId).catch(()=>{});
      }else if(m.type==='fas/ozon-resume'){
        if(await blockedUntil()>Date.now())throw Error('MARKETPLACE_COOLDOWN');
        await serialize(async()=>{const s=await getOzonSession();if(s&&(s.active||s.mobileCandidates?.length||outstanding(s).length))await write(s,{...s,active:true,paused:false,stoppedAt:null,listingEnabled:s.active?s.listingEnabled:true,listingGeneration:generation(s)+1,listingFailedSkus:[],lastError:null,listingStats:stats(s,{phase:'scanning',queued:s.mobileCandidates?.length??outstanding(s).length})});});
        clearTransient();resetPacing();await capture(m.tabId,true);await scanOpenListings();startDrain();await refreshBadge(m.tabId).catch(()=>{});
      } else if (m.type === 'fas/ozon-listing-mode' || m.type === 'fas/ozon-queue-clear') {
        const clear = m.type === 'fas/ozon-queue-clear';
        const enable = !clear && m.enabled === true;
        if(enable && await blockedUntil()>Date.now()) throw Error('MARKETPLACE_COOLDOWN');
        const tab = enable && typeof m.tabId==='number' ? await browser.tabs.get(m.tabId).catch(()=>undefined) : undefined;
        const source = tab?.id != null && !isPriceHelperTab(tab.id) && (safeOzonListingUrl(tab.url??'') || ozonSku(tab.url))
          ? tab.id : undefined;
        await serialize(async () => {
          const s = await getOzonSession();
          if (!s || (clear || m.sessionId !== undefined) && s.id !== m.sessionId) throw Error('RECORDING_CHANGED');
          if (!clear && !s.active) throw Error('Start recording first');
          await write(s,changeOzonListing(s, clear ? 'clear' : enable ? 'on' : 'off', source));
        });
        clearTransient();
        if(enable){resetPacing();await capture(m.tabId,true);await scanOpenListings();startDrain();}
        // Storage changes stop all listing observers, including busy or hidden tabs.
        // Sending another asynchronous stop could cancel an immediate re-enable.
      } else if (m.type === 'fas/ozon-listing-enrich') {
        if(await androidRuntime())throw Error('ANDROID_OPEN_CARD_REQUIRED');
        if(await blockedUntil()>Date.now())throw Error('MARKETPLACE_COOLDOWN');
        const tab=typeof m.tabId==='number'?await browser.tabs.get(m.tabId).catch(()=>undefined):undefined;
        const source=safeOzonListingUrl(tab?.url??'');
        if(!source||tab?.id==null||isPriceHelperTab(tab.id))throw Error('OPEN_A_SUPPORTED_LISTING');
        await serialize(async()=>{
          const s=await getOzonSession();
          if(!s?.active||s.paused||!s.listingEnabled)throw Error('Enable listing collection first');
          if(outstanding(s).length)throw Error('WAIT_FOR_PRIMARY_QUEUE');
          const tabId=tab.id!;
          const queue=queueOzonEnrichment(outstanding(s),s.products,s.id,source,tabId,(await ozonOptions()).queueLimit);
          if(!queue.length)throw Error('NO_DEFERRED_PRODUCTS');
          const ids=s.listingSourceTabIds===undefined?undefined:[...new Set([...s.listingSourceTabIds,tabId])];
          await write(s,{...s,listingQueue:queue,listingSourceTabIds:ids,lastError:null,listingStats:stats(s,{queued:queue.length,phase:'collecting'})});
        });
        startDrain();
      } else if (m.type === 'fas/ozon-listing-rescan') {
        const s=await getOzonSession();
        if(!s?.active||s.paused||!s.listingEnabled)throw Error('Enable listing collection first');
        if(await blockedUntil()>Date.now())throw Error('MARKETPLACE_COOLDOWN');
        const selected=typeof m.tabId==='number'?await browser.tabs.get(m.tabId).catch(()=>undefined):undefined;
        await serialize(async()=>{const latest=await getOzonSession();if(latest?.active&&!latest.paused&&latest.id===s.id&&latest.listingEnabled){
          const ids=latest.listingSourceTabIds;
          const attached=ids!==undefined&&typeof m.tabId==='number'&&safeOzonListingUrl(selected?.url??'')?[...new Set([...ids,m.tabId])]:ids;
          await write(latest,{...latest,listingSourceTabIds:attached,listingStats:stats(latest,{phase:'scanning'})});}});
        if(typeof m.tabId==='number')watchedListings.delete(m.tabId);
        await capture(m.tabId,true);await scanOpenListings();startDrain();
      } else if (m.type === 'fas/ozon-clear') {
        await serialize(async () => {
          const s = await getOzonSession();
          if (s?.active) throw new Error('Stop recording before clearing');
          clearTransient();
          await write(s,null);
          await browser.storage.local.remove(['ozonSession','ozonStateV4']);
        });
      } else if (m.type === 'fas/ozon-add') {
        await capture(m.tabId, true);
      } else {
        const target=await serialize(async()=>{
          if(stopping)throw Error('Recording is stopping');
          const selected=await getOzonSession();
          assertRecordingTarget(selected,m.sessionId);
          stopping=true;
          return selected;
        });
        try {
          // Join already running workers; unstarted work remains durable.
          await drainingJob?.catch(() => {});
          assertRecordingTarget(await getOzonSession(),target?.id??m.sessionId);
          await capture(m.tabId, true);
          await Promise.allSettled([...jobs.values()]);
          await serialize(async () => {
            const s = await getOzonSession();
            assertRecordingTarget(s,target?.id??m.sessionId);
            if (s?.active) await write(s,{...s,active:false,paused:false,listingEnabled:false,listingGeneration:generation(s)+1,stoppedAt:new Date().toISOString(),listingStats:stats(s,{phase:'paused',queued:s.mobileCandidates?.length??outstanding(s).length})});
          });
          watchedListings.clear();
        } finally { stopping = false; }
      }
      const session=await getOzonSession();
      if(m.type==='fas/ozon-stop')assertRecordingTarget(session,m.sessionId);
      return {session};
    };
    void controlDiagnostic('Ozon',m.type,null,m.tabId);
    void (["fas/ozon-start","fas/ozon-resume"].includes(m.type??'')?activateFullMode('ozon',run):run()).then(r=>{void controlDiagnostic('Ozon',m.type,true,m.tabId,r.session?.id);reply(r);},e=>{void controlDiagnostic('Ozon',m.type,false,m.tabId);reply({error:String((e as Error).message??e)});});
    return true;
  });
}
