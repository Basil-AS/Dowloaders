# Сборка из исходников (для ревьюеров AMO)

Нужны: Node.js 22+ и npm 10+ (проверено на Node 22).

```bash
cd forum-article-saver  # если архив распакован — корень этого архива
npm ci                # ставит зависимости строго по package-lock.json
npm run build:firefox # результат: dist/firefox-mv3/ (то, что внутри загруженного zip)
npm run zip           # (опционально) dist/forum-article-saver-<версия>-firefox.zip
```

Инструменты сборки: WXT (Vite), TypeScript, Preact. Код минифицируется стандартным Vite/esbuild.
Сторонний код в сборке: `preact` (интерфейс) и `@mozilla/readability` (выделение основного текста страницы;
версии зафиксированы в `package-lock.json`). HTML-операции в Readability заменены на разбор
в изолированном DOMParser; неиспользуемый канал Preact `dangerouslySetInnerHTML` отключён
на этапе сборки. Обработка HTML описаний товаров тоже использует изолированный DOMParser.
Логика преобразования зафиксирована в `scripts/harden-vendor-dom.mjs`, а Mozilla lint
запускается в CI. После обновления библиотек необходимы повторные браузерные тесты и проверка AMO.

Проверка: `npm run typecheck && npm test` (юнит-тесты), `npm run e2e` (нужен Chromium).

## Firefox для Android и автообновление

- Android: Firefox 142+. Контекстного меню и горячих клавиш там нет — только кнопка расширения (меню «⋮ → Расширения»). На обычном (release) Firefox для Android ставятся только дополнения из каталога AMO (или из своей коллекции в Beta/Nightly); Chrome для Android расширения не поддерживает.
- Автообновление через AMO: отправьте сборку `npm run build:firefox` (без `FAS_SELF_UPDATE`) в каталог addons.mozilla.org (listed) — обновления и Android-установка тогда идут штатно.
- Автоматический выпуск в AMO: workflow `forum-article-saver-release` запускается при изменении версии в `package.json` в `main`, проверяет сборки и исходники, проверяет существующий GUID и все версии в AMO, затем отправляет `listed`-версию с архивом исходников. Нужны секреты `AMO_JWT_ISSUER` / `AMO_JWT_SECRET`. Ручной запуск из Actions на `main` по умолчанию выполняет проверку без отправки; для публикации включите `publish`. Повторная отправка уже существующей listed-версии пропускается. Статус модерации проверяйте в Developer Hub. GitHub Release с ZIP остаётся отдельным процессом. Старый автоматический unlisted-выпуск отключён: AMO требует уникальные версии между каналами.

## Orion (macOS): проверка сборки из исходников

1. `npm ci && npm run build` — результат: `dist/chrome-mv3/`.
2. В Orion откройте **Tools → Extensions → Install from Disk**, выберите ZIP из `npm run zip` или `manifest.json` распакованной сборки, если ваша версия Orion поддерживает такой импорт.
3. В настройках сайта разрешите работу расширения и убедитесь, что режим Compatibility Mode выключен: он отключает расширения.
4. Откройте обычную HTTPS-статью Habr, 4PDA или GitHub, нажмите на расширение и проверьте распознавание, копирование и скачивание.
5. Если Orion сообщает, что расширения недоступны на внутренних страницах, откройте **Tools → Extensions → Console** и проверьте `tabs.query`, `scripting.executeScript` и `tabs.sendMessage`. Orion реализует WebExtensions поверх WebKit, поэтому это тест вручную, а не гарантия CI.

`src/core/tab-target.ts` не выбирает случайную вкладку: запасной поиск среди окон разрешён только при единственном подходящем HTTP(S)-кандидате. `src/core/content-messaging.ts` проверяет наличие обработчика через `fas/ping` и не повторяет потенциально побочный запрос `fas/run`.

## Код сторонних проектов

Часть логики экспорта текущей ветки ChatGPT адаптирована из проекта [thekester/chatgpt-export](https://github.com/thekester/chatgpt-export) (MIT; copyright 2026 Avenel Théophile). Правила исключений GitHub сопоставлены с [coderamp-labs/gitingest](https://github.com/coderamp-labs/gitingest) (MIT; copyright 2024 Romain Courtois). Полные тексты лицензий: `third_party/chatgpt-export.LICENSE` и `third_party/gitingest.LICENSE`. Все компоненты остаются в открытом исходном архиве для проверки Mozilla.

## Android verification (3.13.0)

Android smoke: install listed AMO build when approved, open a long ChatGPT conversation or a GitHub repository, invoke the extension, verify the correct site is selected, wait for the prepared-file notice, return to the website and tap **Скачать**. Test optional native share and retry-copy on a device with denied clipboard permission. Confirm the file is in Android Downloads and inspect its contents; synthetic desktop download events cannot substitute for this device test. Real Android WebExtension package behavior is not covered solely by Gecko desktop emulation.

## Обновление клиентов Android

Три npm-зависимости загружаются из архивов GitHub по SHA коммитов. Контрольные суммы находятся в `package-lock.json`. При `npm ci` скрипт `scripts/prepare-stores.mjs` подготавливает локальные модули для Vite и лицензии. Сборка использует клиент AppGallery, определения запросов и упаковщик RuStore, протокол и логику выдачи Google Play. Изменение ожидаемых границ классических скриптов останавливает сборку. Проверяйте изменения в исходных репозиториях перед принятием обновления.

```sh
npm run update:stores
npm ci
npm run typecheck && npm test
npm run build && npm run build:firefox
npx playwright-core install chromium
CHROMIUM="$(node -p "require('playwright-core').chromium.executablePath()")" node scripts/e2e-stores.mjs
```

Команда обновления читает HEAD веток по умолчанию через Git. Ежедневный workflow проверяет новые ревизии и предлагает обновление двух файлов npm через PR. В настройках Actions нужно разрешить создание PR. Выпущенное расширение получает обновление с новой сборкой после проверки и объединения изменений. Для отката восстановите предыдущие версии обоих файлов npm и пересоберите расширение.
