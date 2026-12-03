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
