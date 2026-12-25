import { boundedResponse, trackTransfer } from './transport';
import { createPlayClient } from '../../vendor/google-play-downloader/client.js';
import { buildApks, inspectApk, MAX_APKS_BYTES, readApkResponse } from '../../vendor/rustore-downloader/js/apks.js';
import type { StoreContext, StoreFile } from './types';

const auth = 'https://auroraoss.com/api/auth';
const workerAuth = 'https://google-play-downloader.basil-as.workers.dev/api/auth';
const google = 'https://android.clients.google.com';
const packageRe = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/;
export const playOrigins = [
  'https://auroraoss.com/*', 'https://google-play-downloader.basil-as.workers.dev/*',
  google + '/*', 'https://play.googleapis.com/*', 'https://*.googleusercontent.com/*',
];

interface Part {
  url: string;
  size: number;
  cookies: unknown[];
}
interface Delivery {
  versionCode: number;
  base: Part;
  splits: Part[];
  additional: unknown[];
}

const isolated: RequestInit = {
  redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
};

// The web client encodes its FDFE headers in an internal relay URL. Decode
// locally and send only to Google. Never forward a relay URL or log a token.
function directTransport(ctx: StoreContext) {
  let stopped = false;
  return async (input: string, init: RequestInit): Promise<Response> => {
    ctx.signal.throwIfAborted();
    if (stopped) throw Error();
    const relay = new URL(input);
    const target = new URL(relay.searchParams.get('url') ?? '');
    if (relay.origin !== 'https://corsproxy.io' || target.origin !== google || target.username || target.password
        || !/^\/fdfe\/(details|delivery|acquire|purchase)$/.test(target.pathname)) throw Error();
    const headers = new Headers();
    for (const pair of relay.searchParams.getAll('reqHeaders')) {
      const i = pair.indexOf(':');
      if (i <= 0) throw Error();
      headers.set(pair.slice(0, i), pair.slice(i + 1));
    }
    const response = await ctx.fetch(target.href, {
      ...init, ...isolated, headers, signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(30000)]),
    });
    if ([401, 403, 429].includes(response.status)) {
      stopped = true;
      void response.body?.cancel();
      throw Error();
    }
    return boundedResponse(response, 8 * 1024 * 1024);
  };
}

async function fetchAuthSession(endpoint: string, body: string, ctx: StoreContext): Promise<{ authToken: string; gsfId: string } | 'retry'> {
  let response: Response;
  try {
    response = await ctx.fetch(endpoint, {
      ...isolated, method: 'POST', headers: { 'Content-Type': 'application/json' },
      body, signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(30000)]),
    });
  } catch {
    ctx.signal.throwIfAborted();
    return 'retry';
  }
  if (!response.ok) {
    void response.body?.cancel();
    return 'retry';
  }
  const session = await boundedResponse(response, 256 * 1024).json();
  if (!session?.authToken || !session.gsfId) throw Error();
  return session;
}

async function resolvePlay(id: string, ctx: StoreContext): Promise<Delivery> {
  const client = createPlayClient(directTransport(ctx));
  ctx.progress('Анонимная сессия Google Play · ARM64');
  try {
    const body = JSON.stringify(client.profileFor('arm64'));
    let session = await fetchAuthSession(auth, body, ctx);
    if (session === 'retry') {
      ctx.progress('Резервная авторизация Google Play · ARM64');
      session = await fetchAuthSession(workerAuth, body, ctx);
    }
    if (session === 'retry') throw Error();
    ctx.progress('Получение файлов Google Play');
    const { app, delivery } = await client.resolve(id, 'arm64', { signal: ctx.signal }, session);
    if (app.package !== id || delivery.versionCode !== app.versionCode) throw Error();
    return delivery;
  } catch {
    ctx.signal.throwIfAborted();
    throw Error('Google Play не выдал приложение для анонимного профиля ARM64. Попробуйте веб-версию.');
  }
}

function trustedPart(part: Part): boolean {
  const u = new URL(part.url);
  return u.protocol === 'https:' && !u.port && !u.username && !u.password
    && (u.origin === google || u.hostname === 'play.googleapis.com' || u.hostname.endsWith('.googleusercontent.com'))
    && Number.isSafeInteger(part.size) && part.size > 0;
}

export async function downloadPlay(id: string, ctx: StoreContext): Promise<StoreFile> {
  if (!packageRe.test(id) || id.length > 255) throw Error('Некорректный пакет Google Play');
  ctx.signal.throwIfAborted();
  const delivery = await resolvePlay(id, ctx);
  const parts = [delivery.base, ...delivery.splits];
  if (parts.some(p => p.cookies.length)) throw Error('Google Play требует временные cookies. Используйте веб-версию.');
  if (delivery.additional.length) throw Error('Нужны дополнительные файлы приложения. Используйте веб-версию.');
  if (!parts.every(trustedPart)) throw Error('Не удалось подтвердить адрес или размер APK.');
  const total = parts.reduce((n, p) => n + p.size, 0);
  if (parts.length > 32 || total > MAX_APKS_BYTES) {
    throw Error('Превышен лимит в 32 APK или 512 МиБ.');
  }
  const monitor = trackTransfer(ctx.transfer);
  const blobs: Blob[] = [];
  for (const part of parts) {
    ctx.signal.throwIfAborted();
    ctx.progress(`Загрузка APK · ${blobs.length + 1} из ${parts.length}`);
    try {
      const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(600000)]);
      const response = await ctx.fetch(part.url, { ...isolated, signal });
      blobs.push(await readApkResponse(monitor(response, part.size, total), part.size, signal));
    } catch {
      ctx.signal.throwIfAborted();
      throw Error('Не удалось получить полный APK с сервера Google. Попробуйте веб-версию.');
    }
  }
  ctx.progress('Проверка APK');
  const versionCode = delivery.versionCode;
  const stem = `${id}-${versionCode}-arm64`;
  if (parts.length === 1) {
    const blob = blobs[0]!;
    const manifest = await inspectApk(blob);
    if (manifest.packageName !== id || manifest.versionCode !== versionCode || manifest.split) {
      throw Error('APK не соответствует карточке приложения.');
    }
    ctx.signal.throwIfAborted();
    return { filename: stem + '.apk', blob, apk:{packageName:id,versionCode,parts:1} };
  }
  const blob = await buildApks(blobs, { packageName: id, versionCode }, { signal: ctx.signal });
  ctx.signal.throwIfAborted();
  return { filename: stem + '.apks', blob, apk:{packageName:id,versionCode,parts:parts.length} };
}
