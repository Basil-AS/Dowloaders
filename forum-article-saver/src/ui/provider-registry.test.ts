import fs from 'node:fs';
import path from 'node:path';
import {describe,expect,it} from 'vitest';
import {marketplaces} from '../core/marketplaces';
import {conversationProviders} from '../sites/conversation-catalog';
import {groupWorkspaceMarketEntries} from './workspace-market-catalog';

const FAVICONS_DIR = path.resolve(__dirname, '../../public/favicons');
const PROVIDER_FAVICON_SRC = fs.readFileSync(path.resolve(__dirname, './ProviderFavicon.tsx'), 'utf8');

function extractFaviconMap(source: string): Record<string, string> {
  const block = source.match(/const faviconFiles:Record<string,string>=\{([\s\S]*?)\};/)?.[1] ?? '';
  const entries: Record<string, string> = {};
  for (const match of block.matchAll(/(\w+):'([^']+)'/g)) {
    entries[match[1]!] = match[2]!;
  }
  return entries;
}

describe('37-provider registry and local favicon integrity', () => {
  const map = extractFaviconMap(PROVIDER_FAVICON_SRC);

  it('registers exactly 37 providers and every local favicon file exists and is non-empty', () => {
    const keys = Object.keys(map);
    expect(keys.length).toBe(37);
    for (const [provider, file] of Object.entries(map)) {
      const fullPath = path.join(FAVICONS_DIR, file);
      expect(fs.existsSync(fullPath), `Missing favicon for ${provider}: ${file}`).toBe(true);
      expect(fs.statSync(fullPath).size, `Empty favicon for ${provider}: ${file}`).toBeGreaterThan(0);
    }
  });

  it('covers every registered marketplace, AI conversation provider, community and store', () => {
    for (const id of Object.keys(marketplaces)) {
      expect(map[id], `Missing favicon mapping for marketplace ${id}`).toBeTruthy();
    }
    const grouped = groupWorkspaceMarketEntries(Object.keys(marketplaces).map(id => ({id})));
    const groupedIds = grouped.groups.flatMap(g => g.items.map(i => i.id));
    expect(grouped.unassigned).toEqual([]);
    expect(new Set(groupedIds)).toEqual(new Set(Object.keys(marketplaces)));

    for (const conv of Object.values(conversationProviders)) {
      expect(map[conv.id], `Missing favicon mapping for AI provider ${conv.id}`).toBeTruthy();
    }
    for (const store of ['googleplay', 'rustore', 'appgallery', 'chromewebstore', 'firefoxaddons', 'edgeaddons']) {
      expect(map[store], `Missing favicon mapping for store ${store}`).toBeTruthy();
    }
    for (const community of ['habr', 'reddit', 'fourpda', 'discourse', 'ntc', 'xda', 'github']) {
      expect(map[community], `Missing favicon mapping for community ${community}`).toBeTruthy();
    }
  });
});
