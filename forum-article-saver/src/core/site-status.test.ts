import { describe, expect, it } from 'vitest';
import { matchSupportedSite } from './site-status';

describe('matchSupportedSite', () => {
  it('recognizes representative URLs across marketplaces, forums, AI chats and stores', () => {
    const cases: Array<[string, string]> = [
      ['https://www.ozon.ru/product/test-123/', 'ozon'],
      ['https://aliexpress.ru/item/100500123456.html', 'ali'],
      ['https://www.wildberries.ru/catalog/123456/detail.aspx', 'wb'],
      ['https://market.yandex.ru/product--test/123', 'yandexmarket'],
      ['https://lavka.yandex.ru/good/test', 'lavka'],
      ['https://www.dns-shop.ru/product/abc/', 'dns'],
      ['https://www.citilink.ru/product/test-123/', 'citilink'],
      ['https://vkusvill.ru/goods/test-123.html', 'vkusvill'],
      ['https://www.perekrestok.ru/cat/123/p/test-123', 'perekrestok'],
      ['https://www.r-ulybka.ru/catalog/goods/123/', 'ulybka'],
      ['https://ggsel.net/catalog/product/123', 'ggsel'],
      ['https://plati.market/itm/test/123', 'plati'],
      ['https://www.amazon.ae/dp/B000123456', 'amazon'],
      ['https://www.noon.com/uae-en/test/N123/p/', 'noon'],
      ['https://chatgpt.com/c/123456', 'chatgpt'],
      ['https://claude.ai/chat/123456', 'claude'],
      ['https://gemini.google.com/app/123456', 'gemini'],
      ['https://chat.deepseek.com/a/chat/s/123', 'deepseek'],
      ['https://aistudio.google.com/prompts/123', 'aistudio'],
      ['https://play.google.com/store/apps/details?id=org.mozilla.firefox', 'googleplay'],
      ['https://www.rustore.ru/catalog/app/ru.example.app', 'rustore'],
      ['https://appgallery.huawei.com/app/C123456', 'appgallery'],
      ['https://chromewebstore.google.com/detail/test/meeidfhagnjhdnbpikinacccpdmdogop', 'chromewebstore'],
      ['https://addons.mozilla.org/en-US/firefox/addon/forum-article-saver/', 'firefoxaddons'],
      ['https://microsoftedge.microsoft.com/addons/detail/test/abcdef', 'edgeaddons'],
      ['https://habr.com/ru/articles/123456/', 'habr'],
      ['https://www.reddit.com/r/programming/comments/abc/test/', 'reddit'],
      ['https://4pda.to/forum/index.php?showtopic=123', 'fourpda'],
      ['https://ntc.party/t/test/123', 'ntc'],
      ['https://xdaforums.com/t/test.123/', 'xda'],
      ['https://github.com/Basil-AS/Dowloaders/issues/1', 'github'],
      ['https://meta.discourse.org/t/test/123', 'discourse'],
    ];
    for (const [url, expectedId] of cases) {
      expect(matchSupportedSite(url)?.id, url).toBe(expectedId);
    }
  });

  it('returns null for unsupported sites and internal browser pages', () => {
    expect(matchSupportedSite(undefined)).toBeNull();
    expect(matchSupportedSite('')).toBeNull();
    expect(matchSupportedSite('chrome://extensions/')).toBeNull();
    expect(matchSupportedSite('about:debugging')).toBeNull();
    expect(matchSupportedSite('https://example.com/')).toBeNull();
    expect(matchSupportedSite('https://microsoftedge.microsoft.com/')).toBeNull();
  });
});
