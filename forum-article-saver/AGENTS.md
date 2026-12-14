# Engineering contract — Forum & Article Saver

Scope: `forum-article-saver/`. Keep public commits free of personal data, tokens, HAR captures, cookies and environment-specific paths.

## Priorities
1. Do not lose or silently change existing exports, recordings, pauses or browser support.
2. Fix measured bottlenecks before adopting packages or replacing working frameworks.
3. Ship small reviewed PRs with a reproducible test and a user-visible improvement. Avoid speculative infrastructure and repeated architecture documents.
4. Work on feature/fix branches, run CI, merge only when all checks pass; create versioned releases from main.

## Boundaries
- `src/sites/`: website-specific detection/parsing. One adapter per integration; do not modify unrelated adapters.
- `src/core/`: parsing, formatters, storage models, queues and browser-independent logic. Prefer pure functions with unit tests.
- `src/entrypoints/`: browser events, permission gates, runtime messaging and UI entrypoints. Never place large DOM walks or bulk storage transformations in event listeners.
- `src/ui/`: presentation. Keep popup concise; no diagnostic prose unless an actual error requires action.
- Use `wxt/browser` only at integration boundaries. Browser background restarts must not destroy durable job or session data.

## Non-negotiable invariants
- Ozon: only valid product pages; unique SKU across tabs; no duplicate count increment; no external telemetry; exported values retained across upgrades.
- The toolbar badge represents captured products during a recording, not the number of tabs. A temporary copy checkmark must not permanently mask it in Zen/Firefox.
- 4PDA: bounded network concurrency; respect rate limits; cached pages and pause/resume remain correct.
- GitHub token is private to extension storage/background; do not leak to pages or logs.
- Gracefully handle invalid data, missing permissions, quotas, browser restarts and removed tabs.

## Required checks
`npm ci && npm run typecheck && npm test && npm run build && npm run build:firefox`

GitHub CI also runs browser E2E and archive verification. Add a regression test for every bug, and workload tests for changes to batching/caching. For Firefox/Zen-specific behavior require manual visual confirmation: Chromium E2E is not proof of Zen compatibility.

## Scope of a PR
State the observable problem, files changed, migration/rollback consequences and how the behavior was verified. Do not label an implementation production-ready merely because it compiles.

## Commerce adapters and listing captures
- A commerce provider has separately testable product-detail parsing and explicitly scoped search/category/seller listing detection. Never treat arbitrary `a[href*=product]` anywhere on a page as a result.
- Separate a target listing candidate (SKU/url/rank/source) from verified full-detail product data. Only verified details increment the toolbar badge; category breadcrumbs are ordered and source-backed.
- Any background detail fetching must require the user's opt-in, use only a declared same-provider origin, bounded concurrency/rate, fail closed on 403/429, and never retry indefinitely, bypass site protection or leak auth/session information.
- Add minimized fixtures for result tiles and excluded recommendation blocks; preserve legacy JSON and Markdown exports. See ARCHITECTURE.md and issue #38.

## Live QA and shared capture modes
Use [LIVE-QA.md](LIVE-QA.md) to verify actual installed extension behavior and independently compare all visible source fields and primary listing IDs. Keep source captures and personal QA results outside git. Fast/full/selective enrichment and shared durable storage are planned in ARCHITECTURE.md; implement provider-specific capabilities on shared infrastructure, do not silently relabel snapshots as full captures. Add synthetic regression evidence and distinguish real-browser proof from fixture tests.
