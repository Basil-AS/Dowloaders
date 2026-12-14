// Limit each operation even if the extension has broader permissions for other tools.
export function storeFetch(origins: string[], signal: AbortSignal, request = globalThis.fetch): typeof fetch {
  // Match patterns are not URLs. Chromium can percent-encode the wildcard
  // when parsing a host. Parse the literal domain and subdomain flag separately.
  const hosts = origins.map(pattern => {
    const match = /^https:\/\/(\*\.)?([a-z0-9.-]+)\/\*$/.exec(pattern);
    if (!match) throw Error('Некорректный шаблон доступа');
    return { domain: match[2]!, subdomains: !!match[1] };
  });
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const allowed = hosts.some(({domain, subdomains}) =>
      url.hostname === domain || (subdomains && url.hostname.endsWith('.' + domain)));
    if (!allowed || url.protocol !== 'https:' || url.port || url.username || url.password)
      throw Error('Недопустимый адрес загрузки');
    signal.throwIfAborted();
    return request(input, {
      ...init, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
      signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal,
    });
  };
}

// Limit decoded bytes even for compressed or chunked responses. Forward chunks
// under backpressure without accumulating a second copy of the APK.
export function boundedResponse(response: Response, maxBytes: number, onBytes?: (n: number) => void): Response {
  if (!response.body) return response;
  let received = 0;
  const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      received += chunk.byteLength;
      if (received > maxBytes) throw Error('Слишком большой ответ магазина');
      onBytes?.(received);
      controller.enqueue(chunk);
    },
  }));
  return new Response(body, { status: response.status, headers: response.headers });
}

// One counter per operation. Limit UI updates to changes in whole percentages.
export function trackTransfer(report?: (received: number, total: number) => void) {
  let received = 0, percent = -1;
  return (response: Response, size: number, total = size) => {
    if (!report || !response.ok) return response;
    const offset = received;
    return boundedResponse(response, size, bytes => {
      received = offset + bytes;
      const next = Math.floor(100 * received / total);
      if (next !== percent) {
        percent = next;
        report(received, total);
      }
    });
  };
}
