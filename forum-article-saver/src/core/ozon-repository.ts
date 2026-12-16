import { browser } from 'wxt/browser';
import { OzonStore } from './ozon-store';
import type { OzonSession } from './ozon-session';

export const ozonRepository = new OzonStore(async () => {
  const values = await browser.storage.local.get('ozonSession');
  return (values.ozonSession as OzonSession | undefined) ?? null;
});
