import {ozonRepository} from './ozon-repository';
import {browser} from 'wxt/browser';
import type {MarketId} from './marketplaces';
const locks=new Map<MarketId,Promise<unknown>>();
/** Full and listing-only recordings have separate storage but must not be
 * active simultaneously for one provider. Serialize their activation. */
export function withCommerceModeLock<T>(market:MarketId,action:()=>Promise<T>):Promise<T>{
  const task=(locks.get(market)??Promise.resolve()).then(action);
  const tail=task.catch(()=>{});locks.set(market,tail);
  void tail.then(()=>{if(locks.get(market)===tail)locks.delete(market);});
  return task;
}
const isActive=async(key:string)=>!!((await browser.storage.local.get(key))[key] as {active?:boolean}|undefined)?.active;
export const fullSessionKey=(market:MarketId)=>market==='ozon'?'ozonStateV4':market==='ali'?'aliSession':market==='wb'?'wbSession':'uaeSession:'+market;
export async function assertFullModeAllowed(market:MarketId){if(await isActive('fastListing:'+market))throw Error('STOP_LISTING_ONLY_RECORDING_FIRST');}
export async function assertFastModeAllowed(market:MarketId){if(market==='ozon'?(await ozonRepository.summary())?.active:await isActive(fullSessionKey(market)))throw Error('STOP_FULL_RECORDING_FIRST');}
export function activateFullMode<T>(market:MarketId,action:()=>Promise<T>){return withCommerceModeLock(market,async()=>{await assertFullModeAllowed(market);return action();});}
