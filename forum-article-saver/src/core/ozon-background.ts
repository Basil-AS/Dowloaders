/** Firefox/Chromium background messaging for Ozon recording controls.
 * Check the handler before issuing a mutating command; never retry the command
 * after a lost response, as the operation may already have taken effect.
 */
export const OZON_BACKGROUND_UNAVAILABLE = 'ozon-background-unavailable';

export class OzonBackgroundUnavailable extends Error {
  constructor() {
    super(OZON_BACKGROUND_UNAVAILABLE);
    this.name = 'OzonBackgroundUnavailable';
  }
}

export interface OzonBackgroundApi {
  sendMessage(message: { type: string; tabId?: number; sessionId?: string; replace?: boolean; enabled?: boolean; mobileMode?: 'guided'|'auto' }): Promise<unknown>;
}

export async function sendOzonControl(
  api: OzonBackgroundApi,
  command: { type: string; sessionId?: string; tabId?: number; replace?: boolean; enabled?: boolean; mobileMode?: 'guided'|'auto' },
): Promise<{ session?: unknown; error?: string }> {
  let ready: unknown;
  try {
    ready = await api.sendMessage({ type: 'fas/ozon-health' });
  } catch {
    throw new OzonBackgroundUnavailable();
  }
  if (ready !== true) throw new OzonBackgroundUnavailable();

  // A command must run at most once. Do not retry if the service worker stops
  // or the popup is disconnected while a long-running capture is in progress.
  let response: unknown;
  try {
    response = await api.sendMessage(command);
  } catch {
    throw new OzonBackgroundUnavailable();
  }
  if (!response || typeof response !== 'object') throw new OzonBackgroundUnavailable();
  return response as { session?: unknown; error?: string };
}
