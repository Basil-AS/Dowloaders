import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  session: { active: false, products: [] as { sku: string }[] },
  setBadgeText: vi.fn(async (_args: { tabId?: number; text: string | null }) => {}),
  setBadgeBackgroundColor: vi.fn(async () => {}),
  setTitle: vi.fn(async () => {}),
  query: vi.fn(async () => [{ id: 3, url: 'https://www.ozon.ru/product/item-123/' }, { id: 5, url: 'https://4pda.to/forum/' }]),
  get: vi.fn(async (id: number) => ({ id, url: 'https://www.ozon.ru/product/item-123/' })),
  onChanged: { addListener: vi.fn() },
  onRemoved: { addListener: vi.fn() },
  onUpdated: { addListener: vi.fn() },
}));
vi.mock('wxt/browser', () => ({
  browser: {
    action: {
      setBadgeText: mocks.setBadgeText,
      setBadgeBackgroundColor: mocks.setBadgeBackgroundColor,
      setTitle: mocks.setTitle,
    },
    tabs: { query: mocks.query, get: mocks.get, onRemoved: mocks.onRemoved, onUpdated: mocks.onUpdated },
    storage: { onChanged: mocks.onChanged },
  },
}));
vi.mock('./ozon-session', () => ({
  getOzonSession: async () => ({ ...mocks.session, id: 'test' }),
}));
import { syncRecordingBadge, setBadge } from './badge';

describe('Firefox toolbar badge inheritance', () => {
  beforeEach(async () => {
    mocks.session.active = false;
    mocks.session.products = [];
    await syncRecordingBadge();
    vi.clearAllMocks();
  });

  it('clears tab-specific checkmark with null and paints global captured-products count', async () => {
    await setBadge(3, '✓', '#2f7d32');
    mocks.session.active = true;
    mocks.session.products = [{ sku: '1' }, { sku: '2' }];
    await syncRecordingBadge(3);
    expect(mocks.setBadgeText).toHaveBeenCalledWith({ tabId: 3, text: null });
    expect(mocks.setBadgeText).toHaveBeenCalledWith({ tabId: 5, text: null });
    expect(mocks.setBadgeText).toHaveBeenCalledWith({ text: '2' });
    expect(mocks.setBadgeText).toHaveBeenCalledWith({ tabId: 3, text: '2' });
    expect(mocks.setBadgeText).not.toHaveBeenCalledWith({ tabId: 3, text: undefined });
  });

  it('removes tab overrides when recording stops', async () => {
    mocks.session.active = true;
    mocks.session.products = [{ sku: '1' }];
    await syncRecordingBadge(3);
    mocks.setBadgeText.mockClear();
    mocks.session.active = false;
    await syncRecordingBadge();
    expect(mocks.setBadgeText).toHaveBeenCalledWith({ text: '' });
    expect(mocks.setBadgeText).toHaveBeenCalledWith({ tabId: 3, text: null });
    expect(mocks.setBadgeText).toHaveBeenCalledWith({ tabId: 5, text: null });
  });
});
