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
