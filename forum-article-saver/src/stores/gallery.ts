import { trackTransfer } from './transport';
import { APP_ID_RE, PACKAGE_RE } from '../../vendor/appgallery-downloader/js/common.js';
import { createClient, isTrustedApkUrl, REGION_PROFILES } from '../../vendor/appgallery-downloader/worker/appgallery.js';
import { inspectApk, MAX_APKS_BYTES, readApkResponse } from '../../vendor/rustore-downloader/js/apks.js';
import type { StoreContext, StoreFile } from './types';

export const galleryOrigins = [
  'https://*.dbankcloud.com/*', 'https://*.dbankcloud.cn/*', 'https://*.dbankcloud.ru/*',
  'https://*.dbankcdn.com/*', 'https://*.dbankcdn.ru/*',
];
const apiHosts = new Set((Object.values(REGION_PROFILES) as Array<{host: string} | null>)
  .map(profile => profile?.host).filter(Boolean));

export async function downloadGallery(id: string, ctx: StoreContext): Promise<StoreFile> {
  const { signal } = ctx;
  signal.throwIfAborted();
  const byPackage = PACKAGE_RE.test(id);
  if (id.length > 300 || (!byPackage && !APP_ID_RE.test(id))) throw new Error('Некорректный ID AppGallery');
  ctx.progress('Запрашиваем карточку AppGallery…');
  const client = createClient((input: string, init: RequestInit) => {
    const target = new URL(input);
    if (target.protocol !== 'https:' || target.port || !apiHosts.has(target.hostname))
      throw new Error('Неизвестный сервер AppGallery');
    // Browser controls User-Agent and Accept-Encoding. Keep the upstream per-attempt timeout.
    return ctx.fetch(target.href, {
      ...init, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', redirect: 'manual',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    });
  }, { signal });
  let appId = id;
  if (byPackage) {
    const { apps } = await client.search(id);
    const matches = apps.filter((app: { packageName: string }) => app.packageName === id);
    if (matches.length !== 1) throw new Error('Откройте карточку AppGallery с идентификатором вида C123');
    appId = matches[0].appId;
  }
  const { app, url } = await client.details(appId);
  if (app.appId !== appId || (byPackage && app.packageName !== id))
    throw new Error('AppGallery вернул другое приложение');
  if (!app.versionName || !isTrustedApkUrl(url)) throw new Error('В текущем регионе нет подтверждённой ссылки на APK');
  ctx.progress('Скачиваем APK из AppGallery…');
  const response = await ctx.fetch(url, {
    signal, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', redirect: 'error',
  });
  const size = app.size || Number(response.headers.get('content-length'));
  if (!response.ok || !Number.isSafeInteger(size) || size <= 0 || size > MAX_APKS_BYTES) {
    void response.body?.cancel().catch(() => {});
    if (!response.ok) throw new Error(`AppGallery APK HTTP ${response.status}`);
    throw new Error('Размер APK неизвестен или превышает 512 МиБ');
  }
  const blob = await readApkResponse(trackTransfer(ctx.transfer)(response, size), size, signal);
  ctx.progress('Проверяем пакет и версию…');
  const manifest = await inspectApk(blob);
  signal.throwIfAborted();
  if (manifest.split || manifest.packageName !== app.packageName ||
      (app.versionCode && manifest.versionCode !== app.versionCode))
    throw new Error('APK не соответствует карточке AppGallery');
  return { filename: `${manifest.packageName}-${manifest.versionCode}.apk`, blob, apk:{packageName:manifest.packageName,versionCode:manifest.versionCode,parts:1} };
}
