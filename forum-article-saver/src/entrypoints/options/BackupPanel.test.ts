import 'fake-indexeddb/auto';
import {h, render} from 'preact';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {ConfirmProvider} from '../../ui/ConfirmDialog';
import {BackupPanel} from './BackupPanel';

vi.mock('wxt/browser', () => ({
  browser: {
    storage: {local: {get: vi.fn(async () => ({}))}},
    runtime: {sendMessage: vi.fn(async () => ({
      marketplace: [],
      recordings: {ozon: 0, ali: 0, wb: 0},
      pauses: {ozon: false, ali: false, wb: false},
      sessions: {ozon: null, ali: null, wb: null},
      tabs: [],
    }))},
  },
}));

describe('BackupPanel', () => {
  let root: HTMLDivElement;

  beforeEach(() => {
    root = document.createElement('div');
    document.body.append(root);
  });

  afterEach(() => {
    render(null, root);
    root.remove();
  });

  it('renders localized RU export and restore controls', () => {
    render(h(ConfirmProvider, null, h(BackupPanel, {ru: true})), root);
    const text = root.textContent ?? '';
    expect(text).toContain('Кэш и данные');
    expect(text).toContain('Создать резервную копию');
    expect(text).toContain('Восстановление из копии');
    expect(text).toContain('Выбрать файл копии');
    expect(root.querySelector('input[type="file"][accept=".json,application/json"]')).not.toBeNull();
  });

  it('renders localized EN export and restore controls', () => {
    render(h(ConfirmProvider, null, h(BackupPanel, {ru: false})), root);
    const text = root.textContent ?? '';
    expect(text).toContain('Cache and data');
    expect(text).toContain('Create backup');
    expect(text).toContain('Restore from backup');
    expect(text).toContain('Choose backup file');
  });
});
