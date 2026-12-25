import { aliKind } from './aliexpress';
import { isOzonPage } from './badge-format';
import { UAE_MARKETS, uaeMarketFromUrl } from './uae-marketplaces';
import { wbKind } from './wildberries';

export interface SupportedSiteMatch {
  id: string;
  label: string;
}

const HOST_RULES: Array<[RegExp, string, string]> = [
  // AI conversations
  [/^(?:www\.)?(?:chatgpt\.com|chat\.openai\.com)$/, 'chatgpt', 'ChatGPT'],
  [/^(?:www\.)?claude\.ai$/, 'claude', 'Claude'],
  [/^gemini\.google\.com$/, 'gemini', 'Gemini'],
  [/^chat\.deepseek\.com$/, 'deepseek', 'DeepSeek'],
  [/^aistudio\.google\.com$/, 'aistudio', 'Google AI Studio'],
  // App & extension stores
  [/^play\.google\.com$/, 'googleplay', 'Google Play'],
  [/^(?:www\.)?rustore\.ru$/, 'rustore', 'RuStore'],
  [/^appgallery\.huawei\.com$/, 'appgallery', 'AppGallery'],
  [/^(?:chromewebstore\.google\.com|chrome\.google\.com)$/, 'chromewebstore', 'Chrome Web Store'],
  [/^addons\.mozilla\.org$/, 'firefoxaddons', 'Firefox Add-ons'],
  [/^microsoftedge\.microsoft\.com$/, 'edgeaddons', 'Edge Add-ons'],
  // Forums, articles & GitHub
  [/^(?:m\.)?habr\.com$/, 'habr', 'Habr'],
  [/^(?:(?:www|old|new|np|sh)\.)?reddit\.com$/, 'reddit', 'Reddit'],
  [/^(?:www\.)?4pda\.to$/, 'fourpda', '4PDA'],
  [/^(?:www\.)?ntc\.party$/, 'ntc', 'NTC.party'],
  [/^(?:www\.)?xdaforums\.com$/, 'xda', 'XDA Forums'],
  [/^(?:www\.)?github\.com$/, 'github', 'GitHub'],
  [/^(?:meta|discuss|community)\.[^/]+$/, 'discourse', 'Discourse'],
];

/**
 * Lightweight URL matcher for all 37 built-in providers so the toolbar icon
 * can react immediately on supported sites without injecting content scripts.
 */
export function matchSupportedSite(url?: string): SupportedSiteMatch | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

  if (isOzonPage(url)) return { id: 'ozon', label: 'Ozon' };
  if (aliKind(url)) return { id: 'ali', label: 'AliExpress' };
  if (wbKind(url)) return { id: 'wb', label: 'Wildberries' };
  const uae = uaeMarketFromUrl(url);
  if (uae) return { id: uae, label: UAE_MARKETS[uae].label };

  const host = parsed.hostname.toLowerCase();
  if (host === 'aliexpress.ru' || host.endsWith('.aliexpress.ru') || host === 'aliexpress.com' || host.endsWith('.aliexpress.com')) {
    return { id: 'ali', label: 'AliExpress' };
  }
  if (host === 'wildberries.ru' || host.endsWith('.wildberries.ru')) {
    return { id: 'wb', label: 'Wildberries' };
  }
  for (const [pattern, id, label] of HOST_RULES) {
    if (pattern.test(host)) {
      if (id === 'chromewebstore' && host === 'chrome.google.com' && !parsed.pathname.startsWith('/webstore')) continue;
      if (id === 'edgeaddons' && !parsed.pathname.startsWith('/addons')) continue;
      return { id, label };
    }
  }
  return null;
}
