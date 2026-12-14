import {
  buildApks, createRuStoreApi, FALLBACK_VERSION_CODE, inspectApk,
  MAX_APKS_BYTES, readApkResponse, trustedRuStoreCdn,
} from '../../vendor/rustore-downloader/client.js';
import type { StoreContext, StoreFile } from './types';

const apiOrigin = 'https://backapi.rustore.ru';
export const rustoreOrigins = [apiOrigin + '/*', 'https://static.rustore.ru/*', 'https://cdn.rustore.ru/*'];
const isPackage = (s: string) => s.length <= 255 && /^[a-zA-Z]\w*(?:\.[a-zA-Z]\w*)+$/.test(s);
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
const integer = (value: unknown) => typeof value === 'number' ||
  (typeof value === 'string' && /^\d+$/.test(value)) ? Number(value) : NaN;

type Row = { url: string; size?: number | string };
type Delivery = { versionCode?: number | string; downloadUrls?: (string | Row)[]; apkUrl?: string };
type Details = { packageName: string; versionCode?: number | string; appId: number | string; versionName?: string; appName?: string };
interface RuStoreApi {
  info(id: string, signal: AbortSignal): Promise<Details>;
  downloadV2(id: number | string, signal: AbortSignal): Promise<Delivery>;
  downloadV1(id: number | string, signal: AbortSignal): Promise<Delivery>;
}

const privateRequest = { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store' } as const;

async function request(ctx: StoreContext, path: string, init: RequestInit) {
  ctx.signal.throwIfAborted();
  const response = await ctx.fetch(apiOrigin + path, {
    ...init, ...privateRequest,
    headers: { ...init.headers, Accept: 'application/json', ruStoreVerCode: FALLBACK_VERSION_CODE },
    signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(25_000)]),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw Object.assign(new Error('RuStore HTTP ' + response.status), { status: response.status });
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0, text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 2 * 1024 * 1024) throw new Error('Слишком большой ответ RuStore');
      text += decoder.decode(value, { stream: true });
    }
  } finally { void reader.cancel().catch(() => {}); }
  let result;
  try { result = JSON.parse(text + decoder.decode()); }
  catch { throw new Error('RuStore вернул некорректный JSON'); }
  if (result?.code !== 'OK' || !result.body || typeof result.body !== 'object')
    throw new Error('RuStore не подтвердил запрос');
  return result.body;
}

function entries(data: Delivery): Row[] {
  const rows = data.downloadUrls;
  if (rows != null && !Array.isArray(rows)) throw new Error('Некорректный список APK');
  if (!rows?.length) return data.apkUrl ? [{ url: data.apkUrl }] : [];
  if (rows.length > 32) throw new Error('Слишком много APK в наборе RuStore');
  return rows.map(row => typeof row === 'string' ? { url: row } : row);
}

export async function downloadRustore(id: string, ctx: StoreContext): Promise<StoreFile> {
  const { signal, progress } = ctx;
  signal.throwIfAborted();
  if (!isPackage(id)) throw new Error('Некорректное имя пакета RuStore');
  const api: RuStoreApi = createRuStoreApi((path: string, init: RequestInit) => request(ctx, path, init));
  progress('Запрашиваем карточку RuStore…');
  const app = await api.info(id, signal);
  if (app.packageName !== id || !positive(integer(app.appId))) throw new Error('RuStore не подтвердил приложение');
  let delivery: Delivery;
  try {
    delivery = await api.downloadV2(app.appId, signal);
  } catch (error) {
    // Older servers may only expose v1. Never retry access or rate-limit errors.
    if (!(error instanceof Error && 'status' in error && [404, 405, 410].includes(Number(error.status)))) throw error;
    delivery = {};
  }
  let rows = entries(delivery);
  if (!rows.length) {
    delivery = await api.downloadV1(app.appId, signal);
    rows = entries(delivery);
  }
  if (!rows.length) throw new Error('RuStore не вернул ссылку на APK');
  const versionCode = integer(delivery.versionCode ?? app.versionCode);
  if (!positive(versionCode) || (app.versionCode != null && integer(app.versionCode) !== versionCode))
    throw new Error('Версия RuStore изменилась или не подтверждена');

  const urls = new Set<string>();
  let total = 0;
  for (const row of rows) {
    if (typeof row?.url !== 'string' || !trustedRuStoreCdn(row.url) || urls.has(row.url))
      throw new Error('Неизвестный CDN или повторная ссылка RuStore');
    urls.add(row.url);
    if (row.size != null || rows.length > 1) {
      if (!positive(integer(row.size)) || (total += integer(row.size)) > MAX_APKS_BYTES)
        throw new Error('Размер APK не подтверждён или превышает 512 МиБ');
    }
  }

  const blobs: Blob[] = [];
  for (const row of rows) {
    signal.throwIfAborted();
    progress(`Скачиваем APK из RuStore · ${blobs.length + 1} из ${rows.length}`);
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(600_000)]);
    const response = await ctx.fetch(row.url, { ...privateRequest, signal: deadline });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('RuStore APK HTTP ' + response.status);
    }
    const size = integer(row.size ?? response.headers.get('content-length'));
    if (!positive(size) || size > MAX_APKS_BYTES) {
      await response.body?.cancel();
      throw new Error('Не удалось подтвердить размер APK RuStore');
    }
    blobs.push(await readApkResponse(response, size, deadline));
  }
  signal.throwIfAborted();
  const name = `${id}-${versionCode}`;
  if (blobs.length === 1) {
    progress('Проверяем APK…');
    const blob = blobs[0]!;
    const manifest = await inspectApk(blob);
    if (manifest.split || manifest.packageName !== id || manifest.versionCode !== versionCode)
      throw new Error('APK не соответствует карточке RuStore');
    return { filename: name + '.apk', blob };
  }
  progress('Проверяем состав APKS…');
  const blob = await buildApks(blobs, { ...app, versionCode }, {
    signal, expectedSizes: rows.map(row => integer(row.size)),
    onProgress: (i: number, n: number) => progress(`Собираем APKS · ${i} из ${n}`),
  });
  return { filename: name + '.apks', blob };
}
