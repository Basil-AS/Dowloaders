/** Вкладка с обычной веб-страницей, где допускается внедрение content script. */
export interface TabCandidate {
  id?: number;
  url?: string;
  pendingUrl?: string;
}

/** URL может отсутствовать без activeTab/host permission — не подменяем вкладку догадкой. */
export function webTabId(tab: TabCandidate | undefined): number | undefined {
  if (!tab || !Number.isSafeInteger(tab.id) || (tab.id ?? -1) < 0) return undefined;
  const url = tab.url ?? tab.pendingUrl ?? '';
  return /^https?:\/\//i.test(url) ? tab.id : undefined;
}

/** Запасной вариант для браузеров, считающих окно popup отдельным окном.
 * Используется лишь когда среди активных вкладок существует ровно один веб-кандидат.
 */
export function uniqueWebTabId(tabs: readonly TabCandidate[]): number | undefined {
  const ids = [...new Set(tabs.map(webTabId).filter((id): id is number => id !== undefined))];
  return ids.length === 1 ? ids[0] : undefined;
}

/** В popup некоторые браузеры возвращают вместо сайта внутреннюю страницу самого расширения.
 * Пробуем последовательно окно popup, последнее активное окно и (только при единственном
 * кандидате) активные вкладки всех окон. Никогда не используем произвольную первую вкладку.
 */
export async function resolveActiveWebTabId(
  query: (filter: { active: true; currentWindow?: boolean; lastFocusedWindow?: boolean }) => Promise<readonly TabCandidate[]>,
  recent?: () => Promise<TabCandidate | undefined>,
  probe?: (id:number)=>Promise<boolean>,
): Promise<number | undefined> {
  const read = async (filter: { active: true; currentWindow?: boolean; lastFocusedWindow?: boolean }) => {
    try { return await query(filter); } catch { return []; }
  };
  const current = await read({ active: true, currentWindow: true });
  const direct = current.map(webTabId).find((id): id is number => id !== undefined);
  if(direct!==undefined)return direct;
  // Fenix normally reports the source tab as active even when the popup is
  // shown. Missing metadata is not the same as a missing tab. Only accept a
  // single active candidate after the permitted document itself responds.
  const unknown= current.filter(t=>t.url===undefined&&t.pendingUrl===undefined&&Number.isSafeInteger(t.id)&&(t.id??-1)>=0);
  if(probe&&unknown.length===1){try{if(await probe(unknown[0]!.id!))return unknown[0]!.id;}catch{/* no access */}}

  const last = await read({ active: true, lastFocusedWindow: true });
  const focused = last.map(webTabId).find((id): id is number => id !== undefined);
  if (focused !== undefined) return focused;

  const sole = uniqueWebTabId(await read({ active: true }));
  if (sole !== undefined) return sole;

  // Firefox Android may open a popup as its own moz-extension tab, making
  // every active tab a browser UI tab. The background keeps the most recently
  // user-activated page ID, not an arbitrary previous tab. Validate the
  // candidate's ID and reject known non-web schemes.
  try {
    const candidate = await recent?.();
    if (!candidate || !Number.isSafeInteger(candidate.id) || candidate.id! < 0) return undefined;
    const url = candidate.url ?? candidate.pendingUrl;
    if(url!==undefined)return /^https?:\/\//i.test(url)?candidate.id:undefined;
    return !probe||await probe(candidate.id!)?candidate.id:undefined;
  } catch {
    return undefined;
  }
}
