import { defineConfig } from 'wxt';
import { fileURLToPath } from 'node:url';
import preact from '@preact/preset-vite';
import { hardenedVendorDom } from './scripts/harden-vendor-dom.mjs';
import { resolveBuildIdentity } from './scripts/build-identity';

export default defineConfig({
  zip: { excludeSources: ['releases/**', 'PLAN-*.md', '**/__pycache__/**'] },
  srcDir: 'src',
  outDir: 'dist',
  vite: ({browser}) => ({
    plugins: [preact(), hardenedVendorDom()],
    // Firefox MV3 runs its background in a DOM-capable event page.
    resolve: { alias: browser === 'firefox' ? {
      'linkedom/worker': fileURLToPath(new URL('./src/background/native-dom.ts', import.meta.url))
    } : undefined }
  }),
  hooks: {
    // runtime-скрипт тянет за собой host_permissions из matches (<all_urls>) — убираем: к страницам доступ только через activeTab.
    // Фон: GitHub API, сырые файлы и официальный XML курса Банка России.
    'build:manifestGenerated': (_wxt, manifest) => {
      // Chrome Web Store counts UTF-16 code units and rejects descriptions > 132.
      if (typeof manifest.description !== 'string' || manifest.description.length > 132) {
        throw new Error('Invalid manifest.description: Chrome Web Store maximum is 132 characters');
      }
      manifest.version_name = `${manifest.version ?? '4.0.0'} (${resolveBuildIdentity()})`;
      manifest.host_permissions = ['https://api.github.com/*', 'https://raw.githubusercontent.com/*', 'https://www.cbr.ru/*', 'https://www.cbr-xml-daily.ru/*', 'https://api.frankfurter.dev/*', 'https://open.er-api.com/*'];
      // Самораспространение (подписанный на AMO unlisted-XPI): Firefox сам проверяет обновления по этой ссылке.
      // В версию для каталога AMO её класть нельзя — там обновления ведёт сам каталог.
      if (process.env.FAS_SELF_UPDATE) {
        const gecko = (manifest.browser_specific_settings ??= {}).gecko as Record<string, unknown>;
        gecko.update_url = 'https://github.com/Basil-AS/Dowloaders/releases/latest/download/updates.json';
      }
    },
  },
  manifest: {
    default_locale: 'en',
    name: '__MSG_extensionName__',
    description: '__MSG_extensionDescription__',
    // Только activeTab: расширение трогает страницу лишь по клику / хоткею / из меню.
    optional_permissions: ['notifications','tabs'],
    permissions: ['alarms', 'activeTab', 'scripting', 'storage', 'contextMenus', 'clipboardWrite'],
    // Нужно только для режима «все вкладки» (запрашивается по кнопке).
    optional_host_permissions: ['https://ozon.ru/*', 'https://*.ozon.ru/*', 'https://aliexpress.ru/*', 'https://www.aliexpress.ru/*', 'https://www.wildberries.ru/*', 'https://wildberries.ru/*', 'https://market.yandex.ru/*', 'https://lavka.yandex.ru/*', 'https://ggsel.net/*', 'https://plati.market/*', 'https://dns-shop.ru/*', 'https://www.dns-shop.ru/*', 'https://citilink.ru/*', 'https://www.citilink.ru/*', '<all_urls>'],
    commands: {
      'ozon-copy': {
        suggested_key: { default: 'Alt+Shift+C' },
        description: 'Копировать товары Ozon, AliExpress или WB',
      },
      'save-page': {
        suggested_key: { default: 'Alt+Shift+S' },
        description: 'Сохранить текущую страницу (настройки по умолчанию)',
      },
    },
    browser_specific_settings: {
      gecko: {
        id: 'forum-article-saver@basil-as.github.io',
        data_collection_permissions: { required: ['none'], optional: ['authenticationInfo'] },
      },
      // Firefox для Android (с 142: там поддерживаются data_collection_permissions)
      gecko_android: { strict_min_version: '142.0' },
    },
  },
});
