import { browser } from 'wxt/browser';
let detected:Promise<boolean>|undefined;
/** OS is authoritative, even with Request Desktop Site/custom UA. The UA is
 * only a fallback for contexts without the runtime API. */
export { detectAndroidRuntime } from './platform';
import { detectAndroidRuntime } from './platform';
export function androidRuntime(){
  return detected??=detectAndroidRuntime(()=>browser.runtime.getPlatformInfo(),globalThis.navigator?.userAgent??'');
}
