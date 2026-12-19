# Privacy Policy — Forum & Article Saver

**Last updated: December 14, 2026**
**Extension:** Forum & Article Saver  
**Source:** https://github.com/Basil-AS/Dowloaders/tree/main/forum-article-saver  
**Support and privacy questions:** https://github.com/Basil-AS/Dowloaders/issues (do not post private information or access tokens in public issues)

## English

### Purpose

Forum & Article Saver is a browser extension for extracting and exporting user-selected articles, forum discussions, comments, and GitHub repository content to TXT, Markdown, and JSON. Access to page content is initiated by a user action, such as clicking the extension, using its shortcut or context menu, or requesting the multi-tab save feature.

### Data processed

**Ozon delivery metadata:** when a product page visibly provides a generic delivery method, estimated date or public price label, the extension can include those details in the local export. Estimates are location-dependent and must not be interpreted as universal. It does not record delivery addresses, exact pickup locations, recipient details, private account information, request headers, cookies, or raw HTML/HAR. Seller reputation metrics are limited to public shop widgets; missing values remain unknown.


- **Webpage content and URLs:** the extension reads the content, title, URL, author information, comments, and other relevant page metadata needed to create an export. It does not continuously record all browsing activity. Only pages requested by the user are processed.
- **Optional Ozon recording:** only after explicitly starting a recording, the extension reads product cards opened or visited on Ozon across tabs and windows, until stopped. Product snapshots (public product fields, price, URL, seller information, timestamp, categories) are stored in local extension storage. **Separate opt-in listing collection:** when enabled, the extension detects product links only within the main results of Ozon search, category or seller pages and sends rate-limited same-origin requests for those product pages, without opening new tabs. Search/category/seller pages are not stored wholesale; verified products and limited source metadata (listing type, position, sanitized URL, which may contain the search query) are saved. Other links, recommendations, account and checkout pages are excluded. You can stop, export, replace or clear the recording. Ozon host access is requested for recording; the explicit copy shortcut uses clipboard write access. The extension does not export cookies, authentication headers, clipboard contents, account details or raw network traffic. Normal same-origin requests may use the browser's existing Ozon session.
- **Local save history:** when enabled, the extension stores up to 50 recent saves (for example, page URL, title, date, format, and filename) in browser local extension storage. Users can disable, export, or clear this history in the settings.
- **Preferences:** format, language, appearance, and extraction settings are stored using browser extension sync storage, which may synchronize them through the user's browser account if browser sync is enabled.
- **Optional GitHub token:** when supplied, a GitHub personal access token is stored in browser local extension storage, not in sync storage. It is sent in authorization headers only to GitHub endpoints `https://api.github.com` and `https://raw.githubusercontent.com`, when needed to fetch requested GitHub content.
- **Temporary processing state:** in-progress downloads, request limits, and processing status may be kept in memory or browser session storage to support pause and resume.

### Android store downloads

The extension recognizes app pages locally. The download tab receives a store identifier and package name or AppGallery ID. After a download request, the selected store and its delivery hosts receive requests for that app, including the network address and applicable generic Android profile. Google Play mode requests an anonymous session from Aurora OSS using a generic ARM64 profile. Temporary session data stays in memory. Requests omit browser cookies and referrers. The extension does not send personal Google credentials or a GitHub token to store services.

Host grants can persist until revoked in browser settings. Files are assembled locally and saved through the browser, which may retain download history. Following the optional fallback link shares the app identifier with the corresponding downloader website and subjects the request to that project's service policies.

### Network requests and third parties

For supported forums and article platforms, the extension can request additional pages or site APIs directly from the user's browser to retrieve the article, comments, or discussion. Those requests go to the sites selected by the user and may use the browser's normal site session. GitHub extraction makes HTTPS requests to GitHub's API and raw content services. These services process requests under their respective privacy policies.

Exported content is saved to a file or copied to the clipboard at the user's request. The extension does **not** upload extracted content, browsing history, or GitHub tokens to a server operated by the extension developer. It does not include developer-operated advertising, analytics, or user tracking.

### Control and deletion

Users can change or reset preferences, disable or clear the extension's save history, remove the GitHub token, and uninstall the extension to remove locally stored extension data. Browser account synchronization of preferences is controlled by the browser's own settings. Files already downloaded or content copied elsewhere must be deleted separately by the user.

### Security and policy compliance

The extension uses browser permissions only to provide its stated functionality. Remote requests to GitHub use HTTPS. Source code is publicly available for review. The use of information received from Google APIs will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements. Data is not sold and is not used for advertising.

This policy will be updated if data handling practices change.

---

## Русский

### Назначение

Forum & Article Saver извлекает и сохраняет по запросу пользователя статьи, форумные темы, комментарии и содержимое GitHub-репозиториев в TXT, Markdown и JSON. Обработка запускается нажатием на расширение, горячей клавишей, пунктом контекстного меню либо функцией сохранения вкладок.

### Обрабатываемые данные

- **Содержимое и адреса страниц:** для экспорта расширение читает текст, заголовок, URL, сведения об авторах, комментарии и относящиеся к материалу метаданные. Постоянного сбора всей истории просмотра нет; обрабатываются страницы, выбранные пользователем.
- **Необязательная запись товаров Ozon:** только после явного запуска записи расширение сохраняет карточки товаров Ozon из разных вкладок и окон до остановки. Поля товара, цены, URL, продавец, категории и время сбора хранятся локально. **Отдельно включаемый сбор из выдачи:** расширение выбирает ссылки только из основного блока результатов поиска, категории или продавца и отправляет ограниченные по частоте запросы к страницам этих товаров на Ozon без открытия новых вкладок. Целиком страницы выдачи не сохраняются; хранятся распознанные товары и минимум сведений об источнике (тип выдачи, позиция, очищенный URL, который может содержать поисковый запрос). Рекомендации и ссылки вне выдачи, личный кабинет и оформление заказа исключаются. Запись можно остановить, экспортировать, заменить или очистить. Для записи запрашивается разрешение на Ozon, для горячей клавиши — запись в буфер обмена. Cookies, заголовки авторизации, содержимое буфера обмена, сведения аккаунта и исходный сетевой трафик не экспортируются. Запросы к страницам Ozon могут использовать существующую авторизованную сессию браузера.
- **История сохранений:** при включённой функции в локальном хранилище расширения сохраняется до 50 последних операций (URL, заголовок, дата, формат, имя файла и т. п.). Историю можно отключить, экспортировать или очистить.
- **Настройки:** формат экспорта, язык, тема оформления и параметры обработки хранятся в хранилище синхронизации браузера. Если синхронизация браузера включена, настройки могут синхронизироваться через учётную запись браузера.
- **Необязательный токен GitHub:** введённый пользователем персональный токен хранится локально в браузере (без синхронизации) и при необходимости передаётся только сервисам GitHub `api.github.com` и `raw.githubusercontent.com` в заголовках авторизации.
- **Временные данные:** состояние загрузки и ограничения запросов могут храниться в памяти или сеансовом хранилище браузера для возможности продолжения загрузки.

### Сетевые запросы и третьи стороны

Для извлечения сообщений и комментариев расширение может обращаться с компьютера пользователя к исходному сайту и его API. Такие запросы могут использовать уже существующую авторизацию пользователя на этом сайте. Для GitHub выполняются HTTPS-запросы к GitHub API и сервису исходных файлов. Обработка запросов этими сайтами регулируется их собственными политиками.

Полученные материалы сохраняются в файл либо копируются в буфер обмена по запросу пользователя. **Разработчик не получает на собственный сервер** извлечённые тексты, историю посещений или токены GitHub. В расширении нет рекламной аналитики, отслеживания пользователей или продажи данных.

### Управление и удаление

Пользователь может изменить или сбросить настройки, отключить и очистить историю сохранений, удалить токен GitHub или удалить расширение. Управление синхронизацией настроек выполняется через настройки браузера. Уже скачанные файлы и скопированные материалы необходимо удалять отдельно.

### Безопасность и соблюдение правил

Разрешения браузера используются для заявленных функций. Сетевые обращения к GitHub выполняются по HTTPS. Исходный код открыт для проверки. Использование данных, полученных через API Google, соответствует правилам Chrome Web Store в отношении пользовательских данных, включая ограничения Limited Use. Данные не продаются и не используются для рекламы.

При изменении способов обработки данных политика будет обновлена.

## Current-conversation and resource export / Экспорт переписки и ресурсов

ChatGPT export is initiated by the user and requests only the currently open conversation/share record. If the direct request is rejected (401/403), the extension may temporarily read the browser's existing ChatGPT session endpoint for an access token and retry the same conversation request. That token is held only in memory for the request, never saved, exported, logged or sent to the developer. When API access is unavailable, the extension uses visible DOM content and marks its export as potentially incomplete. Hidden reasoning and internal tool messages are not exported. Optional resource downloading fetches explicitly referenced images and attachment links directly in the browser; cross-origin requests omit credentials. Archive contents are not uploaded to the developer. The normal local history setting applies to export metadata, including the conversation URL; disable or clear history if desired.

Экспорт ChatGPT запускается пользователем и обращается только к текущей открытой переписке или публичной ссылке. Если прямой запрос отклонён (401/403), расширение может кратковременно прочитать токен существующей сессии ChatGPT и повторить запрос этой же переписки. Токен используется только в памяти, не сохраняется, не записывается в журналы, не входит в экспорт и не передаётся разработчику. Если API недоступен, извлекаются видимые сообщения DOM с предупреждением о возможной неполноте. Скрытые рассуждения и внутренние сообщения инструментов не экспортируются. При включённой загрузке ресурсов расширение запрашивает явно указанные изображения и вложения; междоменные запросы выполняются без учётных данных. Архив не отправляется разработчику. Если включена история, в ней может сохраняться URL переписки; её можно отключить или очистить.

## Optional persistent 4PDA cache / Необязательный постоянный кэш 4PDA

When enabled by the user, the extension stores extracted forum post HTML, message IDs, topic title/URL, page position and capture time in extension-local IndexedDB. This cache survives browser restarts and is shared within the browser profile, not across devices or forum accounts. It does not store full web pages, cookies or authentication tokens as cache metadata. Cached content may contain personal information present in posts. The user can disable caching, remove individual topics or clear all entries in settings. No cached data is uploaded to developer servers. Disabling caching does not remove existing entries.

При включении пользователем в локальной IndexedDB расширения сохраняются блоки сообщений форума, их идентификаторы, заголовок и адрес темы, номер страницы и время сбора. Кэш переживает перезапуск браузера, относится к профилю браузера, не синхронизируется и не привязан к учётной записи 4PDA. Он не хранит целиком страницы сайта, cookies или токены авторизации в метаданных. В сообщениях могут присутствовать персональные данные. В настройках можно отключить кэширование, удалить отдельные темы или очистить весь кэш. Данные не отправляются разработчику. Отключение не удаляет существующие записи.

## Ozon seller profiles / Профили продавцов Ozon

When Ozon recording is active, opening a seller page may store its *public* store name, canonical seller URL, Premium marker, lifetime order and review counts, store age, product average score and visible subscriber statistics in the browser's local extension storage. The exported JSON references each seller once from related products. Product delivery records contain only recognized generic methods, dates and price conditions; account details and delivery addresses are not exported. No raw HAR, browser headers, user cookies or complete HTML pages are stored or published.

Во время записи Ozon открытие страницы продавца может сохранять в локальном хранилище расширения только публичные сведения о магазине: название, канонический URL, Premium, количество заказов и отзывов, срок работы, среднюю оценку товаров и отображаемое число подписчиков. В экспорте товары ссылаются на единую запись продавца. Для доставки сохраняются только распознанные способы, сроки и условия стоимости; данные аккаунта и адреса доставки не экспортируются. HAR, заголовки запросов, cookies и полные HTML-страницы не сохраняются и не публикуются.

**Ozon customs and verified brands:** only the public surcharge amount and its canonical product-specific help link are captured from the dedicated customs widget. The explicit verified-brand names are read from the adjacent public store panel, not unrelated catalog suggestions or raw site data. The shared customs estimator uses the displayed price and explicitly labelled product weight. The official EUR/RUB rate is fetched directly from www.cbr.ru using a date-only query without credentials or product data. The rate is cached locally; observed rate/date, weight and estimate are stored only in local price-watch history. Manual calculator inputs remain temporary. No exact delivery address, cookies, user IDs, authentication headers, complete HTML or HAR files are exported.

**Таможня и проверенные бренды:** из специального блока Ozon сохраняются только публичная приблизительная сумма доплаты и очищенная ссылка на неё; список брендов считывается из раздела магазина. Общий расчёт использует цену и явно подписанный вес карточки. Официальный курс евро загружается напрямую с www.cbr.ru: передаётся только дата, без cookies, данных товара и учётной записи. Курс кешируется локально; курс, дата, вес и оценка сохраняются только в локальной истории мониторинга. Ручные значения не сохраняются. Адрес получателя, cookies, токены, полные HTML и HAR не экспортируются.

## AliExpress.ru

When requested, the extension reads only explicitly selected public product, store and main-listing fields from the rendered document and named storefront widgets. Recording is local, independent of Ozon, and may be exported by the user. While recording, enabled listing collection issues paced ordinary same-origin GETs for the already loaded main-grid product links and deduplicated public store profiles. Requests stop on access restrictions. The optional Load details button can read a public store outside recording. No purchases, coupon activation, private API replay, authentication headers, cookies, user IDs, addresses, raw HTML, HAR or analytics state are saved or transmitted to the developer. Product identifiers, selected SKU, merchant public identifier and clean URLs are retained; displayed price and delivery estimates can depend on session and region.

Расширение считывает только выбранные публичные поля товаров, магазинов и основной выдачи AliExpress.ru. Запись хранится локально. При включении сбора из выдачи во время записи выполняются обычные последовательные GET-запросы к уже обнаруженным публичным карточкам и уникальным профилям магазинов. При ограничении доступа сбор приостанавливается. Кнопка подробностей может считать публичный профиль магазина вне записи. Покупки, активация купонов, воспроизведение приватных запросов, сохранение cookies, токенов, адресов доставки, полного HTML, HAR и данных аналитики не выполняются. Сохраняются публичные ID магазина, товара и выбранного SKU, чистые URL и показанные ценовые условия.

### Мониторинг цен
По кнопке «Следить за ценой» расширение запрашивает доступ к домену карточки.
При работающем браузере оно запрашивает публичный HTML по сохранённой ссылке без cookie.
До 180 последних замеров на товар хранятся локально. Разрешение на системные
уведомления запрашивается при включении уведомлений. Удаление товара удаляет его историю.

### Local diagnostics and AliExpress rendering / Локальная диагностика и загрузка AliExpress

When user-enabled AliExpress collection receives an incomplete public HTML shell, it may load the requested product in an inactive temporary browser tab and read public rendered fields. It does not navigate the user's original tab, replay private APIs, or bypass verification. A local bounded diagnostic log (up to 600 events) records fixed event codes, public product/store IDs, status codes, timings, field-presence flags and transient tab IDs, random task IDs, page counters, and fixed control actions. No cookies, tokens, account details, search URLs, HTML or chat contents are included. Users can copy, export or clear the log via the collapsed Diagnostics & logs section. Nothing is sent to the developer.

При включённом пользователем сборе AliExpress неполный HTML-каркас может быть дочитан в отдельной временной неактивной вкладке обычным браузером. Исходная вкладка не перенаправляется, проверки доступа не обходятся. Локальный журнал до 600 событий содержит только фиксированные коды, публичные ID товаров/магазинов, статусы, время, признаки наличия полей, временные ID вкладок и задач, номера страниц, счётчики и фиксированные команды управления. Cookies, токены, данные аккаунта, поисковые URL, HTML и текст чатов не записываются. Журнал можно скопировать, выгрузить или очистить в разделе «Диагностика и логи». Данные разработчику не отправляются.

### Customs rate fallback / Резервный курс

If the dated Bank of Russia XML endpoint is unavailable, the extension fetches only public currency JSON from www.cbr-xml-daily.ru, without credentials, product data, account information or search queries. The origin of the cached official rate is identified in local observations. No remote script is executed. Manual rate and parcel inputs are temporary.

При недоступности XML ЦБ расширение читает публичный JSON курсов с www.cbr-xml-daily.ru без cookies, данных товара, аккаунта или поиска. Источник курса сохраняется локально; удалённый JavaScript не выполняется. Ручные значения используются только в текущем расчёте.

Price monitoring intervals are stored locally. Users can export their retained price observations as CSV or JSON for a single product or all products. Export is generated locally, without uploading monitoring history to a server. / Интервалы мониторинга сохраняются локально. Историю цен можно выгрузить в CSV и JSON по товару или целиком; данные не отправляются на сервер.

### Wildberries

WB recording and monitoring use explicit optional WB host access. Ordinary background product/seller navigation may use the current browser session and its regional/payment terms. The extension records only product and public seller fields; no account, address, cart, cookies, payment data, reviewer identities or opaque API responses are collected or exported. An optional data-only public card.json fetch derived from the product's image URL uses credentials: omit and no referrer; it is not replayed from HAR. All snapshots, logs, and exports remain local. / WB использует предоставляемый пользователем доступ к площадке. Фоновые вкладки используют обычную сессию браузера, но сохраняются только публичные сведения о товаре и продавце. Курс запрашивается отдельно. История и экспорт локальные.

### Android prepared files and tab selection / Готовые файлы на Android

Explicitly requested exports can be kept in the extension's local IndexedDB until the user deletes them (maximum 12 files, 32 MiB each, 96 MiB total). No automatic upload or eviction. These files can contain the exported page or conversation itself; they are distinct from the sanitized diagnostic log. Private-tab exports are not retained in the persistent inbox; unavailable storage uses a temporary download link. Optional `tabs` access is requested only when the user chooses another tab; it is used for tab selection, not browsing-history collection. Guided marketplace recording retains discovered product links and reads explicitly opened product pages. On Android WB price observations require a matching open product page.

Persistent page-data ingestion rejects messages from private/incognito contexts, including messages sent through an extension UI opened in a private window. Private pages are not added to saved page cache, product recordings, price history, export history, or the persistent prepared-file inbox.

Запрошенные пользователем экспорты могут храниться в локальном IndexedDB расширения до ручного удаления (12 файлов, 32 MiB на файл, суммарно 96 MiB). Автоматической отправки и удаления старых файлов нет. Готовые файлы могут содержать саму выгруженную страницу или переписку и не являются обезличенным журналом диагностики. Экспорты приватных вкладок не записываются в постоянное хранилище; при недоступности хранилища используется временная ссылка. Необязательное разрешение `tabs` запрашивается для выбора другой вкладки, а не для сбора истории посещений. Мобильная запись маркетплейсов сохраняет обнаруженные ссылки и читает открываемые карточки. Для нового замера WB на Android нужна соответствующая открытая карточка.

Постоянное сохранение данных страницы блокирует сообщения из приватного режима, в том числе отправленные через popup или другую страницу расширения, открытую в приватном окне. Данные приватных страниц не попадают в кэш страниц, записи товаров, историю цен, историю экспорта и постоянный буфер подготовленных файлов.

Price monitoring (3.17.2): Ozon and AliExpress now use ordinary browser navigation in a temporary inactive tab, like WB, instead of an anonymous background fetch. Browser-managed cookies and regional/payment conditions may apply; the extension does not extract cookies, account identifiers or authorization tokens. Optional host access is limited to the selected marketplace and its supported canonical aliases. The monitoring history and allowlisted diagnostics are local. Android reads an explicitly opened card. / Мониторинг Ozon и AliExpress использует обычную временную вкладку браузера; cookies управляются браузером, расширение их не извлекает. История и обезличенная диагностика локальные.

### Indicative conversion / Справочная конвертация

For foreign price previews only, an incomplete or unavailable CBR quote may trigger fixed requests for public RUB tables at api.frankfurter.dev and open.er-api.com. No product, amount, search, account, cookies or requested currency list is sent. Conversion and caching are local. Cached estimates show their original effective date. These alternative quotes are excluded from customs calculations and exports.

Если справочного курса ЦБ нет, для предпросмотра цен используются общедоступные таблицы с базой RUB от api.frankfurter.dev и open.er-api.com. Запросы не содержат товар, сумму, поисковую строку, данные аккаунта, cookies или список выбранных валют. Расчёт и кэш остаются в браузере. Для кэшированных оценок указана дата курса. Альтернативные курсы не используются в расчёте таможенных сборов и не попадают в экспорт.
