<div align="center">

<img src="public/icons/icon.svg" alt="Dowloaders" width="76" height="76" />

# Dowloaders — Forum & Article Saver

**Сохраняйте статьи, форумы, ИИ-диалоги, каталоги маркетплейсов, APK/APKS и CRX/XPI локально прямо из браузера.**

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
  <a href="https://addons.mozilla.org/firefox/addon/forum-article-saver/">
    <img src="https://img.shields.io/amo/v/forum-article-saver?label=AMO&color=FF7139" alt="AMO Version" />
  </a>
  <a href="https://chromewebstore.google.com/detail/meeidfhagnjhdnbpikinacccpdmdogop">
    <img src="https://img.shields.io/chrome-web-store/v/meeidfhagnjhdnbpikinacccpdmdogop?label=CWS&color=4285F4" alt="CWS Version" />
  </a>
</p>

[Дизайн](DESIGN.md) · [Архитектура](ARCHITECTURE.md) · [Хранение IndexedDB](STORAGE.md) · [Замеры](PERFORMANCE.md) · [Сборка](BUILD.md) · [Приватность](PRIVACY.md) · [История изменений](CHANGELOG.md)

</div>

---

## Интерфейс (Soft Precision Adaptive)

| Essential · статья и диалог | Compact Pro · карточка и запись | Прямое скачивание APK/CRX/XPI |
| :---: | :---: | :---: |
| ![Popup экспорта статьи на Хабре](../docs/images/essential.png) | ![Popup карточки Ozon с активной записью коллекции](../docs/images/compact-pro.png) | ![Прямое скачивание пакета в один клик из popup](../docs/images/store-popup.png) |

| Рабочая область · каталог 37 интеграций | Настройки → Данные · IndexedDB |
| :---: | :---: |
| ![Страница интеграций в рабочей области](../docs/images/sidebar.png) | ![Резервная копия и восстановление IndexedDB](../docs/images/settings-data.png) |

Снимки выполнены со сборки **4.4.0** на обезличенных тестовых данных.

---

## Поддерживаемые площадки (37 провайдеров)

| Площадка | Действия | Форматы |
| :--- | :--- | :--- |
| **Хабр, Reddit** | Статьи, посты и доступные комментарии | `MD`, `TXT`, `JSON`, `HTML`, `TOON` |
| **4PDA, Discourse, NTC.party, XDA Forums** | Темы, цитаты, код, многостраничный обход. Для 4PDA доступен локальный кэш | `MD`, `TXT`, `JSON`, `HTML`, `TOON` |
| **GitHub** | Дайджест репозитория, Issues, PR, Discussions и списки (для закрытых репо нужен read-only токен) | `MD`, `TXT`, `JSON`, `HTML`, `TOON` |
| **ChatGPT, Claude, Gemini, DeepSeek, Google AI Studio** | Экспорт открытого диалога, веток и кода; ZIP с доступными вложениями | `MD`, `TXT`, `JSON`, `HTML`, `TOON`, `ZIP` |
| **Ozon, Wildberries, AliExpress** | Быстрое копирование карточки/выдачи, фоновая запись коллекций, пауза/стоп, мониторинг цен | `MD`, `TXT`, `JSON`, `TOON`, `CSV` |
| **Яндекс Маркет, Яндекс Лавка, DNS, Ситилинк** | Карточки, выдача, категории, характеристики и цены | `MD`, `TXT`, `JSON`, `TOON`, `CSV` |
| **ВкусВилл, Перекрёсток, Улыбка Радуги** | Карточки товаров, каталоги и запись выдачи | `MD`, `TXT`, `JSON`, `TOON`, `CSV` |
| **GGsel, Plati.market** | Карточки цифровых товаров, явные публичные характеристики и скидки | `MD`, `TXT`, `JSON`, `TOON` |
| **Amazon.ae, noon, Carrefour UAE, Sharaf DG, Emax, Jumbo, Virgin Megastore** | Карточки, каталоги и справочный пересчёт цен в рубли (по официальным курсам ЦБ РФ / резервным источникам) | `MD`, `TXT`, `JSON`, `TOON`, `CSV` |
| **Google Play, RuStore, AppGallery** | Прямая загрузка пакетов с карточки приложения (встроенные клиенты v2.2.0) | `APK`, `APKS` |
| **Chrome Web Store, Firefox Add-ons, Edge Add-ons** | Скачивание дистрибутива расширения с проверкой структуры и SHA-256 | `CRX`, `XPI` |
| **Любые другие сайты** | Универсальный режим чтения (можно отключить в настройках) | `MD`, `TXT`, `JSON`, `HTML`, `TOON` |

---

## Живая иконка и умный бейдж

Иконка на панели браузера мгновенно реагирует на открытую страницу и состояние фоновых задач:

- **Поддерживаемый сайт (37 провайдеров)** — яркая бирюзовая иконка, во всплывающей подсказке указано название площадки; счётчик в покое скрыт.
- **Обычная / служебная страница** — спокойная серо-графитовая иконка без бейджа.
- **Активный сбор / экспорт** — изумрудная иконка с индикатором активности; бейдж показывает счётчик или `%` (`#0b7a6f` в ожидании новых страниц, `#0f8a5f` при движении очереди).
- **Пауза** — янтарная иконка со значком `||` и янтарный бейдж (`#c47c15`).
- **Ошибка / ограничение** — красная иконка со значком `!` и красный бейдж (`#b3261e`).
- **Остановка / завершение** — счётчик полностью очищается (не «залипает» в Firefox и Zen).

---

## Быстрый старт и установка

1. **Магазины (автообновление)**:
   - **Firefox / Zen / Firefox Android**: [Firefox Add-ons (AMO)](https://addons.mozilla.org/firefox/addon/forum-article-saver/)
   - **Chrome / Edge / Brave / Vivaldi**: [Chrome Web Store](https://chromewebstore.google.com/detail/meeidfhagnjhdnbpikinacccpdmdogop)
2. **Вручную из GitHub Releases**: скачайте архив из [Releases](https://github.com/Basil-AS/Dowloaders/releases/latest) и подключите через `chrome://extensions` (Режим разработчика) или `about:debugging#/runtime/this-firefox`.
3. **Использование**: откройте поддерживаемую страницу → нажмите иконку расширения → выберите формат (`MD`, `TXT`, `JSON`, `TOON` и др.) → сохраните файл или скопируйте в буфер. Кнопка **Для ИИ** копирует готовый промпт для анализа.

---

## Запись товаров, выдача и резервные копии IndexedDB

- **Быстрое копирование**: кнопка «Быстро копировать карточку / выдачу» работает мгновенно без запуска фоновой записи.
- **Сбор из выдачи**: переключатель **«Собирать из выдачи»** расположен прямо в панели магазина (включая подкатегории продавцов и брендов Ozon). Во время записи кнопки **Пауза / Продолжить** и **Стоп и скачать** всегда на виду в контрастной полосе статуса.
- **Резервная копия и восстановление**: в разделе **Настройки → Данные** можно выгрузить локальные базы IndexedDB в JSON с контрольной суммой SHA-256 и безопасно восстановить их после проверки схемы, отсутствия активной записи и конфликтов.

---

## Загрузка APK / APKS и CRX / XPI

Откройте карточку приложения или расширения и нажмите **Скачать APK / APKS** (или **Скачать CRX / XPI**) — загрузка и сохранение запускаются сразу во всплывающем окне расширения без открытия новой вкладки. При первом запуске подтвердите временный доступ к серверам магазина; для крупных пакетов доступна кнопка **«В отдельной вкладке ↗»**.

- **Google Play** (v2.2.0): загрузка APK/APKS для профиля ARM64 через анонимную сессию Aurora с автоматическим резервным переключением авторизации на воркер при недоступности `auroraoss.com`, прямой транспорт к Google FDFE/CDN, проверка `AndroidManifest.xml` и ссылка на веб-загрузчик.
- **RuStore** (v2.2.0): API v2 с автоматическим fallback на v1, сборка многотомных `APKS`.
- **AppGallery** (v2.2.0): прямое скачивание APK с учётом региональных профилей.
- **Chrome Web Store / Firefox Add-ons / Edge Add-ons**: скачивание оригинальных байтов `CRX` / `XPI` с проверкой размера, структуры и вычислением SHA-256 (подпись издателя нужно проверять отдельно).

---

## Устранение типовых проблем

| Ситуация | Решение |
| :--- | :--- |
| **Google Play не отдаёт APK** | Убедитесь, что выдано разрешение на хост во вкладке загрузки (включая резервный endpoint авторизации). Если пакет привязан к региону или требует cookies — воспользуйтесь кнопкой «Открыть веб-загрузчик». |
| **Не собирается выдача Ozon / WB / AliExpress** | Проверьте, что включён переключатель **«Собирать из выдачи»**, и плавно прокрутите страницу каталога, чтобы карточки подгрузились в DOM. |
| **Иконка не меняет цвет при переходе по сайтам** | Без дополнительного разрешения `tabs` браузер передаёт URL только для активной вкладки по клику (`activeTab`). После выдачи доступа к вкладкам иконка реагирует мгновенно на любой навигации. |
| **Ошибка при восстановлении резервной копии IndexedDB** | Остановите активную запись коллекций и убедитесь, что файл бэкапа не был изменён вручную (сверяется SHA-256). |

---

## Разработка и проверка

```bash
cd forum-article-saver
npm ci
npm run typecheck
npm test
npm run build
npm run build:firefox
npm run zip
```

Подробности воспроизводимой сборки, обновления клиентов Android и релизных проверок описаны в [`BUILD.md`](BUILD.md) и [`LIVE-QA.md`](LIVE-QA.md).
