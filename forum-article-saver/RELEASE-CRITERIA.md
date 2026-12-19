# Dowloaders 4.0 release criteria ledger

This ledger makes the Issue #101 denominator auditable. It preserves the 27 criteria present in the issue's original status table and first addendum, then separately tracks 11 later acceptance outcomes. The later additions are not folded invisibly into the original 27. The current minimum denominator is therefore **38 criteria**. Any new independently observable release outcome adds another ID.

## Scoring rules

- **Implementation** is complete only when the full code contract for that criterion exists. `Partial` means code exists but at least one required behavior is absent or unproven; it is not counted as complete.
- **Release acceptance** is `Open` until every listed evidence gate passes on the same candidate revision and the evidence is linked. CI or fixture success cannot satisfy live, visual, migration, installed-browser or store-publication gates.
- **Blocked** is not a pass. Record the concrete blocker and continue independent criteria.
- A domain implementation percentage is `criteria with Implementation = Complete / criteria in the domain`. Acceptance percentage is `Accepted criteria / all active criteria`. This intentionally strict score will remain low while any criterion is partial.

## Original 27 criteria

Source: [Issue #101](https://github.com/Basil-AS/Dowloaders/issues/101), body sections “Статус требований 4.0” and “Дополнение: качество карточек и компактное копирование”.

| ID | Criterion | Domain | Implementation | Required release evidence | Acceptance |
| --- | --- | --- | --- | --- | --- |
| A01 | Frontend | Frontend | Partial | Installed Firefox-first review of popup, workspace, settings and interactions; then same-state Chrome evidence | Open |
| A02 | Оформление | Figma/UI | Partial | Current Figma frame comparison for themes, palettes, accents, icons, zoom and native popup shell | Open |
| A03 | Backend | Backend | Partial | Architecture invariants, targeted regression suite, failure/recovery evidence and exact-SHA CI | Open |
| A04 | Стек и AI Skills | Backend | Partial | Reproducible stack/alternative audit, license review and ADRs for decisions | Open |
| A05 | IndexedDB | Backend | Partial | Installed 3.x migration equivalence, backup/restore/rollback, quota/interruption and 100/1k/10k browser-data checks | Open |
| A06 | Job Engine | Backend | Partial | Installed restart/eviction, popup-close, duplicate/late reply, pause/resume/stop/retry and bounded-idle checks | Open |
| A07 | Производительность | Performance | Partial | Comparable 3.25.0/4.0 cold/warm, p50/p95, CPU/RAM, idle, parse/write/export and archive-size measurements | Open |
| A08 | Ozon | Integrations | Partial | Live listing/product/offer/seller data, queue recovery, export counts and 100/1k/10k completion in both browsers | Open |
| A09 | Интеграции | Integrations | Partial | Capability inventory and field-level adapter checks for every registered provider and mode | Open |
| A10 | Существующие сайты | Integrations | Partial | Independent live-page comparison for every supported site, including fields, failures and exported counts | Open |
| A11 | Отказоустойчивость | Backend | Partial | 429/403/503, offline, timeout, cancellation, recovery and no-retry-storm checks across providers | Open |
| A12 | Маркетплейсы | Integrations | Partial | Fast/full/selective collection; seller, offer, variant, price, availability, delivery, dedup and monitoring checks | Open |
| A13 | Валюты | Integrations | Partial | Live source/date/methodology, fallback/offline and original-price preservation checks in UI and exports | Open |
| A14 | APK/APKS | Integrations/Security | Partial | Every package and split verified against mandatory signed fixtures and pinned `apksigner`; identity/trust claims distinguished | Open |
| A15 | ИИ | Integrations | Partial | Long live conversations and branches, accessible attachments, independent Save/Copy/For AI and honest limits | Open |
| A16 | Экспорт | Export | Partial | Exact source-to-file counts/IDs, Unicode/escaping, formats, stop/pause/retry and 100/1k/10k scale | Open |
| A17 | Безопасность | Security | Partial | Sender/payload/permission audit, secret redaction, dependency scan and network/privacy checks | Open |
| A18 | Совместимость | Cross-browser | Partial | Same source/artifact and required site/state coverage across Firefox-first platforms, Chrome and other roadmap targets | Open |
| A19 | Тестирование | Quality | Partial | Unit, integration, E2E, visual, accessibility, migration, load and installed/live evidence on exact candidate | Open |
| A20 | Документация | Release | Partial | Current universal docs, matrix and release notes match merged candidate and known limitations | Open |
| A21 | GitHub | CI/release | Partial | Reviewed GitFlow PR, privacy scan, attributed commits and green required checks on exact head | Open |
| A22 | Релиз | Release | Not started | Alpha, beta, RC, stable artifacts/changelog and verified published versions in each approved store | Open |
| A23 | Копирование одной карточки | Frontend/Integrations | Partial | Compact Markdown clipboard on every commerce provider/browser; correct fields, independence and feedback | Open |
| A24 | Идентификация продавцов | Integrations | Partial | Live selected-offer seller identity, platform shops, conflict/no-ID cases, export and dedup | Open |
| A25 | Полнота и семантика данных | Integrations | Partial | Live provenance and distinction of missing/unloaded/unavailable/conflicting fields; no invented values or lost rows | Open |
| A26 | Большие экспорты и AI-ready | Export/AI | Partial | Full valid JSON, optional multipart compact export/manifests, context limits, deterministic completeness and bounded memory | Open |
| A27 | Оставшиеся release gates | Cross-domain | Partial | Close all storage/job/registry/export/performance/security/store/live/rollback gates listed in Issue #101 | Open |

## Later acceptance outcomes

These are separately tracked because Issue #101 introduced them after the original 27-row denominator.

| ID | Criterion | Domain | Implementation | Required release evidence | Acceptance |
| --- | --- | --- | --- | --- | --- |
| A28 | Citilink and DNS adapters | Integrations | Partial | Live catalog/search/filter/sort/pagination, lazy cards, product fields, dedup and retry in Firefox and Chrome | Open |
| A29 | Export record counts | Export | Partial | Immutable selected snapshot; actual entity/variant/seller/attachment counts reconcile in every applicable format and stopped/paused state | Open |
| A30 | AI prompt contract | AI | Partial | RU/EN, all content kinds, metadata-grounded count checks, preview, no automated send and long/partial export tests | Open |
| A31 | Russian localization and store materials | Frontend/Release | Partial | Complete RU/EN UI/accessibility/errors; manifest/store descriptions, screenshots, changelog and docs without truncation | Open |
| A32 | Real acceptance process | Cross-browser | Not started | Every registered site and action checked on installed builds, field/count evidence linked to exact SHA; automation and live status separated | Open |
| A33 | Chrome Web Store authorization and publication | Release | Partial | Valid publisher authorization, successful workflow, store acceptance and visible released version; AMO/Edge checked separately | Open |
| A34 | Visual polish | Figma/UI | Partial | Figma-matched header/version hierarchy, Chrome popup CSS radii and native border review across themes, scale and surfaces | Open |
| A35 | Yandex Lavka parity | Integrations | Partial | Live search/category/product/full/fast collection, tab isolation, queue recovery, no recommendations/gallery duplicates and dual-browser counts | Open |
| A36 | Recording controls and feedback | UI/Jobs | Partial | Numeric badge, Shift+Alt+C, stop/clear confirmation, per-site progress/recovery and clean non-debug console | Open |
| A37 | Filenames and content completeness | Export | Partial | Safe contextual filenames, Unicode/collision/missing-title cases; full accessible AI/forum/GitHub/article records and attachments reconciled | Open |
| A38 | Dual live Chrome + Firefox matrix | Cross-browser | Not started | Every registered site, applicable mode, fields and export passes independently on the same revision in both browsers | Open |

## Current roll-up

- Original Issue #101 baseline: **0/27 accepted**.
- Later separately tracked outcomes: **0/11 accepted**.
- Current minimum release denominator: **0/38 accepted (0%)**.
- Fully implemented criteria: **0/38 (0%)** under the strict complete-contract rule; the table marks remaining code as `Partial` instead of assigning subjective fractional credit.
- Exact-SHA CI for source `a57cf4d60b795cd13b760695590aef73f6a9c287` passed: [push run](https://github.com/Basil-AS/Dowloaders/actions/runs/50452063920), [PR run](https://github.com/Basil-AS/Dowloaders/actions/runs/50452070661). For source `d67311fe8938906e9863e60318c349b05a7d24b4`, exact-SHA [push](https://github.com/Basil-AS/Dowloaders/actions/runs/50454152621) and [PR](https://github.com/Basil-AS/Dowloaders/actions/runs/50454155779) checks passed; its Chrome, Firefox and source archive hashes are documented in the earlier checkpoint. For source `198d8634494706e956d624f600f6172e184d3219`, exact-SHA [push](https://github.com/Basil-AS/Dowloaders/actions/runs/50457549493) and [PR](https://github.com/Basil-AS/Dowloaders/actions/runs/50457553485) workflows passed. Verified archive SHA-256: Chrome `8666d9c24b276787604d6e80bd333e9f90e7ede4c568f40bbeba3306cfa0cbe3`, Firefox `47844de6b830b0476163d87366278e4bbf52639d7ddc91eebf80b519204efbe3`, sources `aa0c819286dcd019c30761ae1ad2b754f9ea8bc94f0097d9ab3e1894958c3fb0`. The GitHub Actions artifact digests are UI previews: push `bbff9b1fca63bb2ba13b8c41cbb87f6d58fe81a36fd511389e936062ccfc6c12` and PR `e048a3bac9e15c596912ebbd239925d567df95c90b7bebf3b19ce7061ae9e0a0`; browser builds: push `0670e839ede9419f36fbc04b3c77a2b588bf246a7349d2e370092f0465b0184f`, PR `5d577e8387a832159836f9e0a203719c5b82b402ef2f199a3344930a54678ee0`. The local Chromium fixture runner reports 31/31 suites passed, including the 3-format UI and HTML advanced path; this is not full live-site acceptance. Firefox MCP confirms the temporary install identity but does not attest loaded bytes or permit native popup verification. Chrome DevTools and Computer Use could not connect to the existing browser windows. CI does not close native popup, Figma, live-site, migration, performance or store gates.

| Domain | Criteria mapped to the domain | Fully implemented | Implementation completeness | Accepted | Acceptance |
| --- | --- | ---: | ---: | ---: | ---: |
| Frontend | A01, A23, A31, A34 | 0/4 | 0% | 0/4 | 0% |
| Figma / visual | A02, A34 | 0/2 | 0% | 0/2 | 0% |
| Backend | A03, A04, A05, A06, A11 | 0/5 | 0% | 0/5 | 0% |
| Integrations | A08, A09, A10, A12, A13, A14, A15, A24, A25, A28, A35 | 0/11 | 0% | 0/11 | 0% |
| Performance | A07 | 0/1 | 0% | 0/1 | 0% |
| Cross-browser | A18, A32, A38 | 0/3 | 0% | 0/3 | 0% |

Domain memberships overlap by design; do not sum these denominators. A criterion counts complete only when its whole row is complete, not when one feature slice or test exists.
