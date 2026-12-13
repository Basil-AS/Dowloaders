# Forum & Article Saver: architecture and 4.0 gates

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
