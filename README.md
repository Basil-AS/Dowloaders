<div align="center">

<img src="forum-article-saver/public/icons/icon.svg" alt="Dowloaders" width="84" height="84" />

# Dowloaders (Forum & Article Saver)

**Локальное браузерное расширение для сохранения статей, форумов, ИИ-диалогов, карточек и каталогов маркетплейсов, а также загрузки APK/APKS и CRX/XPI.**

<p>
  <a href="https://addons.mozilla.org/firefox/addon/forum-article-saver/">
    <img src="https://img.shields.io/badge/Установить_в-Firefox_Add--ons-FF7139?style=for-the-badge&logo=firefox-browser&logoColor=white" alt="Firefox Add-ons" />
  </a>
  <a href="https://chromewebstore.google.com/detail/meeidfhagnjhdnbpikinacccpdmdogop">
    <img src="https://img.shields.io/badge/Установить_в-Chrome_Web_Store-4285F4?style=for-the-badge&logo=google-chrome&logoColor=white" alt="Chrome Web Store" />
  </a>
  <a href="https://github.com/Basil-AS/Dowloaders/releases/latest">
    <img src="https://img.shields.io/badge/Скачать_сборку-GitHub_Releases-181717?style=for-the-badge&logo=github&logoColor=white" alt="GitHub Releases" />
  </a>
</p>

<p>
  <a href="https://github.com/Basil-AS/Dowloaders/actions/workflows/forum-article-saver.yml">
    <img src="https://github.com/Basil-AS/Dowloaders/actions/workflows/forum-article-saver.yml/badge.svg?branch=main" alt="CI/CD" />
  </a>
  <a href="https://github.com/Basil-AS/Dowloaders/actions/workflows/forum-article-saver-release.yml">
    <img src="https://github.com/Basil-AS/Dowloaders/actions/workflows/forum-article-saver-release.yml/badge.svg?branch=main" alt="Firefox AMO Deploy" />
  </a>
  <a href="https://github.com/Basil-AS/Dowloaders/actions/workflows/forum-article-saver-chrome-store.yml">
    <img src="https://github.com/Basil-AS/Dowloaders/actions/workflows/forum-article-saver-chrome-store.yml/badge.svg?branch=main" alt="Chrome Web Store Deploy" />
  </a>
</p>

<p>
  <a href="https://addons.mozilla.org/firefox/addon/forum-article-saver/">
    <img src="https://img.shields.io/amo/v/forum-article-saver?label=Firefox%20AMO&color=FF7139&logo=firefox-browser&logoColor=white" alt="AMO Version" />
  </a>
  <a href="https://chromewebstore.google.com/detail/meeidfhagnjhdnbpikinacccpdmdogop">
    <img src="https://img.shields.io/chrome-web-store/v/meeidfhagnjhdnbpikinacccpdmdogop?label=Chrome%20Web%20Store&color=4285F4&logo=google-chrome&logoColor=white" alt="CWS Version" />
  </a>
  <a href="https://github.com/Basil-AS/Dowloaders/releases/latest">
    <img src="https://img.shields.io/github/v/release/Basil-AS/Dowloaders?label=GitHub%20Release&color=0b7a6f" alt="Latest Release" />
  </a>
  <a href="forum-article-saver/PRIVACY.md">
    <img src="https://img.shields.io/badge/Privacy-Local--first-0f766e" alt="Privacy Local-first" />
  </a>
</p>

[Полная документация расширения](forum-article-saver/README.md) · [История изменений](forum-article-saver/CHANGELOG.md) · [Архитектура](forum-article-saver/ARCHITECTURE.md) · [Приватность](forum-article-saver/PRIVACY.md) · [Безопасность](SECURITY.md) · [Сборка](forum-article-saver/BUILD.md)

</div>

---

## Интерфейс

Расширение использует адаптивный дизайн **Soft Precision Adaptive** со светлой и тёмной темами, системным переключением, 5 цветовыми палитрами и поддержкой **Firefox, Zen, Chrome, Edge и Firefox Android**.

| Essential · статья и диалог | Compact Pro · карточка и запись | Прямое скачивание APK/CRX/XPI |
| :---: | :---: | :---: |
| ![Popup экспорта статьи на Хабре](docs/images/essential.png) | ![Popup карточки Ozon с активной записью коллекции](docs/images/compact-pro.png) | ![Прямое скачивание пакета в один клик из popup](docs/images/store-popup.png) |

| Рабочая область · 37 интеграций | Настройки · резервная копия IndexedDB |
| :---: | :---: |
| ![Рабочая область Dowloaders с каталогом интеграций](docs/images/sidebar.png) | ![Резервная копия и восстановление IndexedDB с проверкой SHA-256](docs/images/settings-data.png) |

---

## Магазины и статус публикаций

| Платформа / Магазин | Ссылка | Статус деплоя |
| :--- | :--- | :--- |
| **Firefox / Zen / Firefox Android** | [Firefox Add-ons (AMO)](https://addons.mozilla.org/firefox/addon/forum-article-saver/) | Автопубликация из `main` ([`forum-article-saver-release.yml`](.github/workflows/forum-article-saver-release.yml)) |
| **Google Chrome / Brave / Vivaldi / Opera** | [Chrome Web Store](https://chromewebstore.google.com/detail/meeidfhagnjhdnbpikinacccpdmdogop) | Автопубликация из `main` ([`forum-article-saver-chrome-store.yml`](.github/workflows/forum-article-saver-chrome-store.yml)) |
| **Microsoft Edge** | Установка из [Chrome Web Store](https://chromewebstore.google.com/detail/meeidfhagnjhdnbpikinacccpdmdogop) или ZIP из [Releases](https://github.com/Basil-AS/Dowloaders/releases/latest) | Edge поддерживает расширения Chrome Web Store напрямую |
| **GitHub Releases (ZIP + SBOM + SHA256SUMS)** | [Последний релиз](https://github.com/Basil-AS/Dowloaders/releases/latest) | Автосборка + `SHA256SUMS.txt` + SPDX 2.3 SBOM ([`forum-article-saver.yml`](.github/workflows/forum-article-saver.yml)) |

---

## Основные возможности (37 провайдеров)

| Категория | Поддерживаемые площадки | Возможности и форматы |
| :--- | :--- | :--- |
| **Статьи и форумы (7)** | Хабр, Reddit, 4PDA, Discourse, NTC.party, XDA Forums, GitHub | Статьи, ветки, комментарии, дайджест репозиториев, Issues/PR/Discussions. Форматы: `MD`, `TXT`, `JSON`, `HTML`, `TOON` |
| **ИИ-чаты (5)** | ChatGPT, Claude, Gemini, DeepSeek, Google AI Studio | Экспорт открытых диалогов, ветвлений и кода, ZIP с вложениями. Форматы: `MD`, `TXT`, `JSON`, `HTML`, `TOON` |
| **Маркетплейсы РФ и цифровые товары (12)** | Ozon, Wildberries, AliExpress, Яндекс Маркет, Яндекс Лавка, DNS, Ситилинк, ВкусВилл, Перекрёсток, Улыбка Радуги, GGsel, Plati.market | Быстрое копирование карточки/выдачи, фоновая запись коллекций (пауза/стоп/очередь/чекпоинты), мониторинг цен. Форматы: `MD`, `TXT`, `JSON`, `TOON`, `CSV` |
| **Маркетплейсы ОАЭ (7)** | Amazon.ae, noon, Carrefour UAE, Sharaf DG, Emax, Jumbo, Virgin Megastore | Карточки, каталоги и справочный пересчёт цен в рубли. Форматы: `MD`, `TXT`, `JSON`, `TOON`, `CSV` |
| **Магазины приложений Android (3)** | Google Play, RuStore, AppGallery | Прямое скачивание `APK` / `APKS` (клиенты v2.2.0, автоматическое резервирование авторизации Google Play ARM64, проверка `AndroidManifest.xml`) |
| **Магазины расширений (3)** | Chrome Web Store, Firefox Add-ons, Microsoft Edge Add-ons | Прямое скачивание `CRX` / `XPI` с проверкой структуры и контрольной суммы SHA-256 |
| **Любые другие сайты** | Универсальный режим чтения | Извлечение основного текста статьи с очисткой от лишней разметки |

### Живая иконка и умный бейдж

Иконка на панели браузера автоматически отражает состояние текущей вкладки и фоновых задач, не держа лишнего счётчика в покое:

| Состояние иконки | Когда показывается | Бейдж |
| :--- | :--- | :--- |
| **Бирюзовая (активная)** | Открыт один из 37 поддерживаемых сайтов | Пусто (готов к сохранению) |
| **Серо-графитовая (спокойная)** | Обычная или служебная страница (`chrome://`, `about:`) | Пусто |
| **Изумрудная с точкой** | Идёт сбор коллекции или экспорт | Счётчик / `%` (`#0b7a6f` ожидание, `#0f8a5f` движение очереди) |
| **Янтарная с `\|\|`** | Запись поставлена на паузу | Счётчик (`#c47c15`) |
| **Красная с `!`** | Ошибка, ограничение или капча | Счётчик / `!` (`#b3261e`) |

---

## Быстрая установка

### Из магазинов (рекомендуется)
- **Firefox / Zen / Firefox Android**: откройте страницу в [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/forum-article-saver/) и нажмите «Добавить в Firefox».
- **Chrome / Edge / Brave / Vivaldi**: откройте страницу в [Chrome Web Store](https://chromewebstore.google.com/detail/meeidfhagnjhdnbpikinacccpdmdogop) и нажмите «Установить».

### Ручная установка из GitHub Releases
1. Скачайте актуальный архив (`chrome-mv3.zip` или `firefox-mv3.zip`) из [GitHub Releases](https://github.com/Basil-AS/Dowloaders/releases/latest) и при желании сверьте хеш по `SHA256SUMS.txt`.
2. **Chrome / Edge**: откройте `chrome://extensions`, включите **Режим разработчика** и перетащите распакованную папку с `manifest.json`.
3. **Firefox / Zen**: откройте `about:debugging#/runtime/this-firefox` → **Загрузить временное дополнение** → выберите `manifest.json` (для постоянной установки используйте [AMO](https://addons.mozilla.org/firefox/addon/forum-article-saver/)).

---

## Самостоятельные парсеры

В корне репозитория также находятся автономные JS-скрипты, которые можно запускать напрямую в консоли браузера без установки расширения:

| Файл | Назначение |
| :--- | :--- |
| [`4pda_parser.js`](4pda_parser.js) | Сохранение тем и сообщений форума 4PDA |
| [`github_discussions_parser.js`](github_discussions_parser.js) | Выгрузка веток GitHub Discussions |
| [`habr_reddit_parser.js`](habr_reddit_parser.js) | Экспорт статей Хабра и постов Reddit с комментариями |
| [`ntcparty_parser.js`](ntcparty_parser.js) | Сохранение обсуждений NTC.party |

---

## Безопасность, приватность и разработка

- **Local-first**: никакой телеметрии, аналитики и скрытой отправки данных. Все коллекции хранятся локально в IndexedDB с поддержкой экспорта и безопасного восстановления резервных копий (проверка SHA-256 и схем).
- **Минимальные права**: доступ к странице только через `activeTab`; дополнительные домены запрашиваются исключительно по явному действию пользователя.
- Подробная документация, инструкции по сборке и устранению неполадок: **[`forum-article-saver/README.md`](forum-article-saver/README.md)**.
