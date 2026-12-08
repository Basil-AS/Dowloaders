import { describe, expect, it } from 'vitest';
import { isAndroidBrowser, isFirefoxAndroid, detectAndroidRuntime } from './platform';

describe('browser platform', () => {
  const firefox='Mozilla/5.0 (Android 16; Mobile; rv:155.0) Gecko/155.0 Firefox/155.0';
  it('distinguishes Android Firefox from Android Chromium and desktop Firefox', () => {
    expect(isFirefoxAndroid(firefox)).toBe(true);
    expect(isFirefoxAndroid('Mozilla/5.0 (Android 15; Mobile) Fenix/145')).toBe(true);
    expect(isFirefoxAndroid('Mozilla/5.0 (Android 14; Mobile) Chrome/150')).toBe(false);
    expect(isFirefoxAndroid('Mozilla/5.0 (Windows NT 10.0; rv:155.0) Firefox/155.0')).toBe(false);
    expect(isAndroidBrowser(firefox)).toBe(true);
    expect(isAndroidBrowser('Mozilla/5.0 (Macintosh; Intel Mac OS X)')).toBe(false);
  });
});

it('detects real Android despite desktop UA and falls back only when the runtime API is absent',async()=>{
  const desktop='Mozilla/5.0 (X11; Linux x86_64; rv:155.0) Gecko/20100101 Firefox/155.0';
  expect(await detectAndroidRuntime(async()=>({os:'android'}),desktop)).toBe(true);
  expect(await detectAndroidRuntime(async()=>({os:'linux'}),'Android Firefox')).toBe(false);
  expect(await detectAndroidRuntime(async()=>{throw Error('missing');},'Android Firefox')).toBe(true);
});
