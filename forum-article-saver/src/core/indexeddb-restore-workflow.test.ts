import 'fake-indexeddb/auto';
import {afterEach,describe,expect,it} from 'vitest';
import type {WorkOverview} from './messages';
import {prepareIndexedDbBackup} from './indexeddb-backup';
import {
  describeRestoreError,
  executeIndexedDbRestore,
  hasActiveWriters,
  inspectIndexedDbBackup,
} from './indexeddb-restore-workflow';
import {IndexedDbRestoreError} from './indexeddb-restore';
import {SNAPSHOT_DATABASES} from './indexeddb-snapshot';
import {WATCH_PREFIX} from './price-watch';

const idleWork = (): WorkOverview => ({
  marketplace: [],
  recordings: {ozon: 0, ali: 0, wb: 0},
  pauses: {ozon: false, ali: false, wb: false},
  sessions: {ozon: null, ali: null, wb: null},
  tabs: [],
});

const emptyStorage = {
  get: async () => ({}),
  getKeys: async () => [],
};

async function deleteAllDatabases() {
  for (const name of SNAPSHOT_DATABASES) {
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
  }
}

async function seedPriceHistoryDb() {
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.open('fas-price-history-v4', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('config');
      const heads = db.createObjectStore('heads', {keyPath: 'id'});
      heads.createIndex('next', 'meta.next', {unique: false});
      db.createObjectStore('orders', {keyPath: 'id'});
      db.createObjectStore('points', {keyPath: ['id', 'seq']});
    };
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('points', 'readwrite');
      tx.objectStore('points').add({id: 'ozon:123', seq: 1, at: 1700000000000, price: 4990});
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
    req.onerror = () => reject(req.error);
  });
}

describe('indexeddb-restore-workflow', () => {
  afterEach(async () => {
    await deleteAllDatabases();
  });

  it('detects active writers across marketplace, tabs, sessions and collections', () => {
    expect(hasActiveWriters(idleWork())).toBe(false);
    expect(hasActiveWriters({...idleWork(), marketplace: [{id: 1, site: 'Ozon', tabId: 5, kind: 'product', item: '1'}]})).toBe(true);
    expect(hasActiveWriters({...idleWork(), tabs: [{tabId: 1, phase: {kind: 'run', runId: 'r1', startedAt: 1}}]})).toBe(true);
    expect(hasActiveWriters({...idleWork(), sessions: {ozon: {active: true, count: 1, paused: false, error: false, pending: 0, failed: 0}, ali: null, wb: null}})).toBe(true);
    expect(hasActiveWriters({...idleWork(), fastCollections: {dns: {id: 'c1', mode: 'listing_only', active: true, count: 2, paused: false, error: false, pending: 0, failed: 0}}})).toBe(true);
  });

  it('inspects and restores a verified backup when writers are idle and no legacy conflict exists', async () => {
    await seedPriceHistoryDb();
    const backup = await prepareIndexedDbBackup();
    const preview = await inspectIndexedDbBackup(backup.bytes);
    expect(preview.databaseCount).toBe(1);
    expect(preview.recordCount).toBe(1);
    expect(preview.databases[0]?.name).toBe('fas-price-history-v4');

    await deleteAllDatabases();
    const result = await executeIndexedDbRestore(backup.bytes, {
      storage: emptyStorage,
      readActiveWork: async () => idleWork(),
    });
    expect(result.status).toBe('complete');
    expect(result.restoredDatabases).toEqual(['fas-price-history-v4']);
    expect(result.recordCount).toBe(1);
  });

  it('rejects restore when active writers are running without touching IndexedDB', async () => {
    await seedPriceHistoryDb();
    const backup = await prepareIndexedDbBackup();
    await deleteAllDatabases();

    await expect(executeIndexedDbRestore(backup.bytes, {
      storage: emptyStorage,
      readActiveWork: async () => ({
        ...idleWork(),
        tabs: [{tabId: 7, phase: {kind: 'run', runId: 'run-1', startedAt: 1}}],
      }),
    })).rejects.toMatchObject({code: 'ACTIVE_WRITERS'});
  });

  it('rejects restore when legacy storage records exist for a target database', async () => {
    await seedPriceHistoryDb();
    const backup = await prepareIndexedDbBackup();
    await deleteAllDatabases();

    const legacyKey = `${WATCH_PREFIX}ozon:123`;
    await expect(executeIndexedDbRestore(backup.bytes, {
      storage: {
        get: async () => ({[legacyKey]: {id: 'ozon:123'}}),
        getKeys: async () => [legacyKey],
      },
      readActiveWork: async () => idleWork(),
    })).rejects.toMatchObject({code: 'LEGACY_CONFLICT'});
  });

  it('formats localized RU and EN error messages', () => {
    const err = new IndexedDbRestoreError('ACTIVE_WRITERS', null, []);
    expect(describeRestoreError(err, true)).toContain('Остановите активный сбор');
    expect(describeRestoreError(err, false)).toContain('Stop active recordings');
    expect(describeRestoreError(new Error('IDB_SNAPSHOT_HASH'), true)).toContain('SHA-256');
  });
});
