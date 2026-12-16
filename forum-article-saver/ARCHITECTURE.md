# Архитектура Dowloaders 4.0

Порядок работ и условия выпуска описаны в [ROADMAP.md](ROADMAP.md). [DESIGN.md](DESIGN.md) задаёт пользовательские представления. [AUDIT.md](AUDIT.md) фиксирует выбор стека и выявленные ограничения. Исторические планы ниже сохраняют контекст задач и контрактов.

## Реализация в ветке 4.0

- WXT собирает Manifest V3 для Chromium и Firefox. TypeScript и Preact остаются на границе браузера и интерфейса. Парсеры используют независимые адаптеры и читают только необходимые данные открытой страницы.
- Ozon хранит данные по SKU в IndexedDB. Пакеты миграции проверяются до публикации заголовка. Ревизия, поколение очереди и срок захвата защищают от поздних результатов. Краткая сводка обновляет значок. Полная запись и откат описаны в [STORAGE.md](STORAGE.md).
- Сбор выдачи отделён от чтения деталей и от сохранённых результатов. Переключатель останавливает приём и обработку выдачи. Очистка выключает сбор и удаляет незавершённые задания. Яндекс Маркет сохраняет снимок выдачи, если совпадение карточки, SKU и продавца не подтверждено.
- Справочный пересчёт Amazon.ae отделён от таможни. Сначала используется официальный курс и резервный транспорт, затем Frankfurter, ExchangeRate-API и проверенный кэш. В интерфейсе видны дата и источник. Для AED при наличии USD дополнительно проверяется согласованность соотношения.
- Права магазинов приложений запрашиваются по действию пользователя. Клиенты поставляются по проверяемым ревизиям. Официальная установка Google Play доступна через вкладку магазина. Прямой APK использует отдельный анонимный механизм.
- Popup использует Essential и Compact Pro по контексту. Sidebar открывается во вкладке настроек, сохраняет старые якоря. Тяжёлые панели магазинов и графики загружаются при открытии. Производительность измеряется по методике [PERFORMANCE.md](PERFORMANCE.md).

## Baseline
WXT + TypeScript + Preact remain in 3.10: they already support Firefox/Chrome MV3, modular site adapters and compact UI. Do not rewrite frameworks without benchmarks. Bound expensive DOM parsing, browser.storage writes, concurrency and in-memory caches first.

Existing modules: `src/sites/` (site adapters), `src/core/` (domain/format/storage/queues), `src/entrypoints/` (browser boundary), `src/ui/` (presentation). Keep these boundaries, introduce new abstractions only when they remove repeated implementation.

## 4.0 milestones

### M1 — Durable per-product Ozon storage
Replace the full `ozonSession.products` value in `storage.local` with an IndexedDB repository keyed by (sessionId, SKU). Keep metadata and count small. Support transactional upsert, batch export and a cursor. Migration must copy legacy data, verify it, and only then mark the new version active. On failure retain the original. Test 1,000–10,000 products, quota failures, repeated SKUs, interruption, export equivalence, and browser restarts.

### M2 — Job engine
Introduce typed job states (idle/running/paused/completed/failed), cancellation, bounded queues, request deduplication, retries with rate-limit awareness, and persisted restart-safe checkpoints. Avoid infinite polling and content observers after a tab/job finishes. 4PDA pause and partial download must not regress.

### M3 — UI and adapter contracts
Split large popup into generic actions/progress and site-specific presentation. Keep the toolbar badge for Ozon capture count and avoid verbose diagnostic text. Site onboarding requires one adapter + fixtures + tests; no duplicated browser event handlers. Enforce keyboard operation, small-screen layout, accessibility and reduced motion.

### M4 — Proof of production readiness
Automated Chrome and Firefox builds, browser E2E, integration tests for permission lifecycle, storage migrations and worker restarts. Manual Zen test must confirm multi-tab badge count and successful export. Record measured CPU/heap/DOM scans/storage writes/ZIP size before claiming optimization. CI must include runtime dependency security audit. Releases must be verified, tagged, and published only after CI passes; signed Firefox XPI needs AMO credentials.

## Definition of done
A 4.0 release requires preserved user data and export compatibility, bounded load under stress, verified Zen toolbar behavior and passing cross-browser tests. Until then ship compatible incremental 3.x releases; no speculative full rewrite.

## Universal extension roadmap (after the 4.0 foundation)

**Product concept:** one extensible local-first collection/export engine with domain-specific records and site adapters. New sites are plugins, not changes to every layer of the extension. The goal is shared infrastructure with strict domain semantics—not one mega-parser that guesses what every page means.

### Four layers

1. **Browser/runtime:** permissions per provider, source tab lifecycle, background/worker restarts, bounded event queues, capture badge, cancellation, consent and local storage.
2. **Normalized domain records:** versioned `Product/Seller/Offer/Delivery`, `Conversation/Message`, `Community/Topic/Post`, `Repository/Issue/PullRequest/Discussion`. Include source IDs, timestamps, optionality, provenance and confidence; do not coerce unrelated concepts into one generic blob.
3. **Provider adapters:** detect, capabilities, extract, observe (optional), normalize, validate and serialize. Keep selectors, known quirks, authentication restrictions and fixtures inside each adapter. Reuse shared engines for proven Discourse/XenForo-like sites.
4. **Operations and presentation:** one bounded job engine, safe IndexedDB repositories, progress/errors and export pipeline. Generic UI displays capabilities; provider-specific controls stay small and opt-in. Formatting plugins produce Markdown/JSON and optional TXT/HTML/CSV.

### Domains and rollout

| Domain | Starting point | Candidate adapters | Contract issue |
| --- | --- | --- | --- |
| Commerce | Ozon product recording | Wildberries, Yandex Market, Perekrestok, VkusVill and future stores | [#38](https://github.com/Basil-AS/Dowloaders/issues/38) |
| AI conversations | ChatGPT exporter | Gemini, Claude, DeepSeek | [#39](https://github.com/Basil-AS/Dowloaders/issues/39) |
| Communities | 4PDA, Discourse, XenForo | XDA, NTCParty, other forums | [#40](https://github.com/Basil-AS/Dowloaders/issues/40) |
| Software collaboration | GitHub repo/issues/PR/discussions | More GitHub views, providers when grounded | [#40](https://github.com/Basil-AS/Dowloaders/issues/40) |

**Ozon data priorities:** item rating and number of reviews; seller rating and count, seller profile and tenure/registration age **only when documented and available**; delivery ETA/range, shipping and pickup conditions, price terms and stock. Delivery estimates depend on location/option/time; record observation context, never infer an address or claim that a missing value is zero. Keep seller rating separate from item rating; absent fields remain null. Additional fields become schema extensions with backward compatibility and source evidence.

**Development order:** finish the 4.0 migration and job engine (#32/#33), stabilize provider registration and popup (#34), add detailed Ozon fields and verify Zen (#35/#38), then expand into one provider at a time. ChatGPT/4PDA/GitHub parity tests must continue passing through each addition. No mass rewrite or bulk automatic enablement of site permissions.

**Acceptance for each new provider:** real-world fixtures (redacted), robust detect/parse, dedup and pagination tests, data semantics and failure modes, bounded resource usage, local-only processing by default, granular permissions, export parity and a real-browser smoke check. No private chat contents, authentication tokens, addresses or account identifiers committed to this public repository.

## Ozon multi-mode capture — implementation boundary (3.11, evolving to 4.0)

Two opt-in behaviors share one SKU-keyed session, export and toolbar count:
1. **Opened product pages:** the user opens a product in any Ozon tab; the existing injected content parser reads that document and later lazy sections. When a seller page is opened during recording, the extension also reads the public shop overview (Premium, shop age, ratings, orders and review counts) into a separate seller registry even with listing-product collection disabled.
2. **Target listing capture:** a user visits Ozon search, category (including category/brand filter) or seller result pages. Only product URLs inside positively identified primary result widgets are eligible. Sidebar suggestions, home-page recommendations, carousels, banners, unrelated navigation and ads outside the result root are never collected.

The second mode must be switched on separately in the popup. It watches only the current DOM results and added cards while scrolling, not additional search pages or pagination that the user never viewed. Candidates are deduplicated across tabs by SKU, then fetched by a bounded paced pool from the corresponding Ozon tab as same-origin GET requests and parsed from returned HTML without opening tabs. No off-site API, login bypass, cookies export or background crawler. The user can disable the mode independently, and stopping the recording stops subsequent writes. If the Ozon HTML blocks/requires a client-side session, return an explicit failure, never invent a partial record. There is no fixed per-session request cap. A configurable bounded pending queue (default 192, max 512), 1–4 simultaneous detail reads (default 2; Android 1), a shared minimum request-start interval (default 1.8 s; at least 1.2 s), and stop-on-401/403/429/503 or a configurable consecutive-failure budget prevent unbounded request bursts. Accepted candidates are persisted in the session before acknowledgement; a result and queue removal commit together. Unavailable source tabs detach pending work until a compatible listing is reattached. A generation prevents stale writes after pause/resume. A fair per-market shared/exclusive lane coordinates Ozon listing work with price monitoring.

**Data contract:** preserve `categoryPath` and `breadcrumbs` as ordered lists, where each breadcrumb has `position`, `name`, canonical URL and `kind: category|filter`. The brand suffix in a category URL is navigation context, not necessarily a standalone taxonomy node. A listing-sourced record also includes `captureSource` (listing type, sanitized URL, position and collection time). These fields are exported in normalized JSON schema v2 (top-level sellers referenced by product sellerId); legacy local product recordings remain readable. Product ratings, seller ratings and seller tenure are distinct; delivery ETA is not guessed from time-of-day or IP.

**Known 3.11 limitations / 4.0 hardening:** source widget names may change. Missing a validated primary result root means no background fetch; add test fixtures for newly confirmed names instead of loosening to global anchors. Listing-page GETs may be blocked or not contain the hydrated content; never evade anti-automation controls. The queue is persisted in the session; full per-product IndexedDB storage and migration remain planned. Migrate to an IndexedDB-backed checkpoint queue with IDB per-SKU records (#32/#33), error budgets, explicit pause/retry and cancellation, source snapshots, per-field provenance and request-throughput metrics. Browser tests should include multi-tab result collections, recommendation exclusion, reactive lists, user cancellation, relaunch, tab navigation, 403/429, browser quotas and the Zen toolbar badge.


### Ozon enriched export and privacy
Seller status, metrics and tenure are extracted from verified merchant widgets, not from arbitrary page text. Product specifications may be nested in recognized product detail widgets. Delivery is a location-dependent snapshot of *explicitly visible* generic labels/dates/costs, never the recipient name, precise destination, address, account attributes or whole HTML/state. Unrecognized values remain null. JSON export v2 uses seller entities once (products refer by sellerId); the local legacy session structure is unchanged. User-adjustable queue/batch/interval/failure-budget values are sanitized and may not disable throttling. Shop-page and product-page markup patterns are validated using synthetic fixtures derived from observed widget structure; changed Ozon layouts still need regression testing. All synthetic test fixtures use generic data; never commit a raw HAR or authenticated page dump.

### Ozon customs and verified-brand parsing
- Ozon product widget `webIconWithText` with `/modal/customs-duty?product_id=<SKU>`: parse the visible approximate RUB surcharge **only** when the referenced SKU matches the current product. Store it separately from the product price and never copy any tracking parameters from the source href.
- Optional **Russia-only** calculator accepts manually supplied declared *parcel* value in RUB, gross weight and EUR/RUB rate. Rules checked 2026-12-07 against [Ozon customs documentation](https://docs.ozon.ru/common/ozon-global/customs/?country=RU): value >200 EUR or gross weight >31kg; max(15% excess value, 2 EUR per excess kg); 689 RUB processing charge when duty applies. Without weight the model provides a lower bound, not a full total. Product prices and promo-card discounts must not be automatically treated as an authoritative customs declaration; Ozon's quote takes precedence.
- Verified brands are read **only** from the `cellList` immediately following the seller info heading `Проверенные бренды магазина`; no generic page-wide scraping and no company contact/address parsing. Store once in `sellers[].verifiedBrands`. Offer an explicit refresh when the user expands late-loaded store details.
- HTML fixtures and tests use synthetic product details and neutral sentinels. Source captures must never be committed.


## Universal capture quality and collection modes — planned 3.x / 4.0 work

The current registry contains 13 commerce providers and 10 site adapters. Keep the implementation and QA inventory derived from the registry; [LIVE-QA.md](LIVE-QA.md) defines the real-browser verification protocol. The following is a backlog, not a claim that the features or live validation are complete. Existing implementation remains compatible while this work is delivered in small PRs.

### P0 — Verified collection and comprehensive field coverage (#35, #38, #39, #40)

- Audit every existing adapter and actual UI mode against real Chrome pages, then verify Firefox/Zen and Android separately. Record a local provider × page type × operation × format × field matrix with an independent source-of-truth. Distinguish real-browser and synthetic evidence.
- Commerce discovery: exact primary result identity, exclusion of recommendations/recent history/secondary grids, dedup per provider and variant/offer, empty result handling, virtualized rows, pagination and source attribution. Never filter primary results by query text or admit unrelated open cards. Keep count of detected, queued, processed, failed, pending and unscanned rows; count unique entities, not fetch attempts. Expose coverage for the observed range, not an unsupported claim about the full marketplace.
- Enrich all applicable public product/seller/offer/delivery/media fields; preserve per-field source, observation time, units and optionality. Include ingredients, nutritional information, full descriptions/specs, variants, stock, price types, promotions, delivery/returns, galleries, documents and seller metrics when actually available. Generalize the existing Ozon-specific improvements, not a single mega-parser.
- Continue the shared commerce contract: distinguish actual price basis, review counts and rating votes; the common retail parser now preserves gallery and explicit composition data and combines matching structured data with DOM details. Complete the remaining variant, offer, coupon and delivery semantics with source-backed fixtures.
- Preserve the richest verified fields during partial updates; prevent cross-SKU/variant/source contamination. Never silently turn unavailable into zero or a placeholder into a complete description. Track field statuses (observed, absent, not applicable, deferred, blocked, unsupported, parse error, conflict), evidence type and parser version. No raw account/telemetry state export.
- For chat/forum/article/repository domains prove message/post/file/text/resource coverage and ordering, correct branches, pagination, filters, attachments, and explicit partial export warnings. Add minimal redacted fixtures for each confirmed defect.

### P1 — Shared capture depth: fast / full / selected enrichment (new cross-provider capability)

- Fast / snapshot: collect all relevant fields already rendered or present in validated source state of the current primary listing/page, including listing images, price and availability, without product-detail navigation or extra per-item fetches. Useful for all commerce providers; for article/chat/forum/repository adapters expose a loaded-content snapshot where meaningful. Never label fast output as complete; do not make it the hidden replacement for the existing behavior.
- Full: keep the current detailed behavior as the default until user-controlled migration. Enrich all discovered entities within the explicitly selected scope using provider adapters, standard pagination/scrolling/rendered detail loading where supported, bounded request budget, rate limits and permission checks. Do not autonomously traverse beyond consented scope or bypass provider limits. Keep normal user-driven browsing as the default for catalog navigation; any future explicit traversal control needs its own scope, budget, cancellation and acceptance tests.
- Selective enrichment: upgrade chosen/all incomplete records from fast snapshots without rescanning or losing existing data; allow explicit retries. Record `captureMode`, field availability and source, scope, counts and incomplete reasons in exports. Separate discovered, snapshot and verified-detail counts. Badge and progress must identify what they count.
- Use one shared capability model (`supportedModes`, `supportedFields`, page types, resource options), controller and export contract. Provider-specific detection, mapping, detail steps and exceptions remain in adapters. Existing controls for full/partial/percent and price monitoring remain separate; no promise of the same capabilities on every domain. Compact consistent UI, settings per provider/operation, explicit switching and predictable pause/resume.
- Acceptance: snapshot mode never starts detail requests; full mode does not silently omit available detail fields; upgrades retain data and provenance; identical scope yields identical eligible identity sets; verify mode switch, pause, restart, export and mixed-site sessions.

### P2 — Durable local repositories and scalable job engine (#32, #33)

- Extend the per-SKU IndexedDB work to all commerce records and the shared durable job registry. Store pending discovery buffers and provenance before acknowledging observation; current in-page buffers are not a durable substitute when a tab navigates before admission. Preserve admitted and observed-but-unadmitted rows; attach a compatible source only after origin/identity checks. Use transactional data+checkpoint updates, cursor/streaming exports and versioned, idempotent migrations with rollback.
- Replace large array rewrites and unbounded DOM scans with indexed upserts, batched writes, bounded observer work, incremental detection and clear progress. Benchmark synthetic 100/1000/10000 items, not stress tests against live providers; measure CPU, heap, queue delay, network, export latency and storage writes.
- Shared scheduling across marketplace capture, enrichment, price monitoring and other exports: independent provider lanes, global helper budget, fair pacing, cancellation and generations, retry/backoff with explicit reasons, no hidden retries after stop, no orphan helpers. No forced increase of concurrency beyond supported site budgets.

### P3 — Common UI, diagnostics, exports and release gates (#34, #35)

- Consistent compact recording controls, fast/full selector where supported, per-site and global pause/stop/clear, transparent counts, accessible graph/keyboard, and meaningful progress when totals are unknown. History, price monitoring and independent jobs must not overwrite one another. Keep settings and UI modular.
- Versioned common schemas and compatibility fixtures; JSON with source/coverage, human-readable Markdown and CSV where appropriate, local-only evidence. Preserve old export readers and field names during migration; add source-preserving extensions. Standard filename composition, optional field selection and selected-record export.
- Test permission lifecycle, storage quota/migration, retry/rate limits, restart, multiple tabs/sites, mobile flow, actual installed browser UI and archive integrity. Separate live smoke from deterministic tests. Add regression tests for all reported data-loss defects; no release with failing required checks or misleading completeness.
- Maintain GitHub release archives and AMO/Chrome Web Store publication guardrails; verify actual publication, do not treat successful upload or main merge as a published release. Actual store-side permissions/review errors must remain explicit.

Delivery order: P0 baseline and urgent fixes first, P1 fast/full contract and adapter-by-adapter parity, P2 durable storage/scheduling, P3 integrated UX/release gates. Cross-cutting work can be staged independently when it has a measured benefit and backwards-compatible acceptance tests. Keep #32–#35 and #38–#40 as the existing tracking issues; add sub-tasks only for concrete gaps.


## Общий слой записей и файлов

- `recording-store.ts` хранит заголовок и строки по пространствам имён, `recording-repository.ts` обслуживает доступ и компактные уведомления. Неизменившиеся массивы сохраняют индексы; состояние и строки публикуются одной транзакцией. Отдельная база Ozon сохраняется для совместимости.
- `serial-executor.ts` и `drain-scheduler.ts` разделяют сериализацию мутаций и объединение сигналов запуска. Очереди адаптеров сохраняют собственные правила маршрутизации, поколения, ограничения запросов и идентификации. Это ещё не общий механизм аренды заданий для всех площадок.
- `retry-read.ts` допускает один повтор только для пустого временного результата чтения, с проверкой активности и обычным ограничением площадки. Повтор при блокировке, ошибке идентичности или частичной карточке запрещён.
- `recording-subscription.ts` и `CommerceCardActions.tsx` используются общими панелями. Подписка не считает уведомление полным снимком. Показатели пересчитываются по изменившемуся снимку.
- `json-collection.ts` разделяет подготовку метаданных, проекцию карточки, подсчёт покрытия и формирование файла. Синхронный и порционный пути используют один контракт; поля полного экспорта не урезаются.


### Мониторинг цен

- `price-history-store.ts` владеет индексом расписания, метаданными, порядком и наблюдениями. `watch-storage.ts` обеспечивает миграцию и уведомления. Фоновые задания используют только индекс срока и метаданные до получения цены.
- Глобальный интервал и связанные расписания изменяются одной транзакцией. Повторы и защитные паузы площадок остаются отдельными от интервала. При рестарте очищается незавершённый индикатор проверки; расписание сохраняется.
- Интерфейс обновляет отдельный товар по компактному сигналу, сохраняет состояние графика и лениво строит раскрываемую историю. Полное чтение коллекции необходимо при первоначальном открытии или полной синхронизации.


### Общий жизненный цикл задач commerce

`job-engine.ts` определяет аренду с токеном владельца, поколением сессии, сроком и номером попытки. Ozon сохраняет прежнюю схему очереди и 120-секундный срок; Wildberries, AliExpress и общий адаптер магазинов используют тот же контракт на существующих строках задач (180 секунд). Не создаётся отдельный источник истины: захват фиксируется до запроса, данные и терминальное состояние — одной транзакцией. Повторный захват разрешён после срока или смены поколения. Просроченный ответ не может завершить новый захват, а освобождение сравнивает токен. Для старых задач отсутствие аренды означает готовность к захвату.

Пауза, возобновление, смена режима и остановка инвалидируют соответствующие поколения. Ручное чтение может завершить ожидающее задание, не допуская последующего фонового перезаписывания. `job-recovery.ts` использует один минутный будильник для AliExpress, WB и общих магазинов; Ozon сохраняет свой адресный будильник аренды. Обычная обработка запускается сразу. Вспомогательные вкладки и мониторинг сохраняют общий лимит и сериализацию по площадке. Проверки аренды используют индекс неизменяемого списка заданий. Внутренние записи захвата и освобождения не публикуют лишние сигналы интерфейсу.

Это общий контракт долговечных задач сбора, а не утверждение об exactly-once сетевом запросе. Сбой после получения ответа, но до фиксации может привести к повторному чтению после истечения аренды. Отмена не гарантирует прекращения уже начавшегося запроса в браузере; поздний ответ не принимается. Экспорт, форумные загрузки и APK/APKS пока используют отдельные жизненные циклы.

AliExpress фиксирует фактический момент начала запроса после получения общего сетевого ресурса. Ограничение площадки публикуется до освобождения ресурса; учитывается положительный Retry-After, при отсутствии — минутная пауза, а более длинная действующая блокировка не сокращается. Мониторинг и запись используют общий срок блокировки.


### Экспорт и управление быстрым сбором

`RecordingStore.openCollection` выдаёт ревизионно ограждённые страницы из индекса порядка. `fast-listing-export.ts` использует общую проекцию и заголовки форматов, собирает имя файла по двум первым различным названиям и фактическому счётчику. Отправка начинается только после успешной финальной проверки. `patchFast` атомарно изменяет управляющие поля и сводку без чтения строк. Полные сессии маркетплейсов пока сохраняют прежний путь выгрузки; новый интерфейс страниц доступен для дальнейшего подключения.

`resetFast` удаляет диапазон строк неактивной записи и фиксирует новый заголовок или tombstone. `appendFast` использует пакетные запросы `getKey` по уникальным идентичностям, сохраняя порядок подтверждения, лимит объёма и первые наблюдения.

`patchTaskLease` — специализированный путь для внутреннего перехода аренды: подтверждает ревизию и выбранную строку, изменяет только lease и при необходимости pacing, сохраняет неизменяемые снимки для читателей. Завершение с новой карточкой остаётся атомарной полной мутацией сессии. Отдельная индексированная выборка ожидающих задач ещё не подключена.

### Событийный watchdog commerce

`job-recovery.ts` сверяет компактные состояния при старте и изменении активности записи. `writeRecording` уведомляет планировщик после подтверждённой транзакции, не полагаясь на событие UI. Один минутный watchdog существует только при активной неприостановленной сессии, в том числе при временно пустой очереди; это сохраняет восстановление пропущенного сигнала о новых задачах. При подтверждённом простое alarm удаляется. Ошибка чтения оставляет возможность восстановления. Ручной режим может сохранять watchdog пока пользователь явно ведёт запись; точный срок следующей аренды пока не планируется адресно. Ozon и мониторинг цен сохраняют отдельные планировщики.

### Лёгкие маршруты и общий UI-каркас

`ozon-routes.ts`, `wildberries-routes.ts`, `retail-routes.ts` и существующий `aliexpress-routes.ts` — определения маршрута и идентичности без импортов парсеров. `marketplaces.ts` использует общий индекс retail-host, разрешая хост один раз; прежние exports сохраняются через re-export. Новый слой не расширяет разрешения и не меняет политики URL. Остальные доменные реестры необходимо довести до единого typed capability contract. `AppHeader` объединяет знак и переключатель темы без импорта адаптеров; рабочая область использует плоские секции. Проверять размеры bundles и визуальные регрессии отдельно.

### Export lifecycle and recovery fences

The shared export lifecycle accepts a terminal event only for the currently running run ID and matching adapter. A duplicate start cannot reopen the same run; a new run may replace it. The workspace and content receiver share the same cancellation capability for 4PDA and all registered conversation providers. Cancellation fences resource acquisition and delivery, without promising recovery of uncached AI responses. A new wake during a failed drain remains pending and is processed without overlapping workers; the original failure is still surfaced. A failed watchdog alarm reconciliation is retried on a subsequent activity notification even if the state did not change. This does not yet consolidate marketplace task rows, package jobs, or forum checkpoints into one durable dispatcher.

### Selected-record stop fence

Contextual Stop & download sends the selected recording ID. Every full-recording handler validates a supplied ID before mutating and before returning the selected snapshot; long-running Ozon and AliExpress stops also fence the final write against the recording observed at entry. Stale IDs fail with RECORDING_CHANGED, rather than stopping or exporting a replacement. Existing ID-less global controls remain compatible and are not yet fully identity-fenced. Synthetic installed-browser regressions exercise stale stops followed by successful stops and exports for each provider family.
