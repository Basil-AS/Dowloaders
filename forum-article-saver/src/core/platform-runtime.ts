import { browser } from 'wxt/browser';
import { isFirefoxAndroid } from './platform';
let detected:Promise<boolean>|undefined;
/** OS is authoritative, even with Request Desktop Site/custom UA. The UA is
 * only a fallback for contexts without the runtime API. */
export function detectAndroidRuntime(getInfo:()=>Promise<{os:string}>,ua:string):Promise<boolean>{
  return Promise.resolve().then(getInfo).then(info=>info.os==='android',()=>isFirefoxAndroid(ua));
}
export function androidRuntime(){
  return detected??=detectAndroidRuntime(()=>browser.runtime.getPlatformInfo(),globalThis.navigator?.userAgent??'');
}
