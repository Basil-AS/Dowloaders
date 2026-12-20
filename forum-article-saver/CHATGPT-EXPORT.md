# ChatGPT, Claude and Gemini

See the [comparison of 14 implementations](CHAT-EXPORT-COMPARISON.md).

ChatGPT follows older pages with before and newer pages with after when the initial response advertises a forward cursor. Missing continuations and repeated pages stop export. A matching DOM preview only enriches an API message when it includes the complete API text.

Claude reads the selected branch on /chat/ when the open page has a matching same-origin resource entry. No account listing is requested. Only human and assistant text blocks are included. Shared pages and unavailable trees use the DOM.

Gemini reads the page on app, gem and share routes. All three adapters share a bounded two-direction scroll pass with overlapping snapshots, restoration and cancellation. The pass stops after 1,600 steps or four minutes. Pages with slow loading, streaming, collapsed content or ambiguous repeated text without stable identifiers can have gaps or duplicates. DOM results always include a warning. Wait for generation to finish before exporting.

## Based on MIT-licensed upstream code

- [thekester/chatgpt-export](https://github.com/thekester/chatgpt-export) (MIT): the current-branch graph walk, message visibility rules and optional temporary session-backed request are **adapted** in `src/sites/chatgpt-archive.ts` / `chatgpt.ts`. Attribution and full upstream MIT license: [third_party/chatgpt-export.LICENSE](third_party/chatgpt-export.LICENSE).
- [rashidazarang/chatgpt-chat-exporter](https://github.com/rashidazarang/chatgpt-chat-exporter) (MIT): research only; virtual scroll and DOM fixture ideas, no copied code.
- The extension's archive/ZIP writer, sanitization and UI remain separate implementations, not a byte-for-byte import of the upstream extension.

## Extraction order

1. Read only the **currently open** conversation/share response with existing browser credentials. The API mapping gives a chronological current branch even when ChatGPT virtualizes earlier messages out of the DOM. Check a returned conversation ID against the URL; ignore internal/tool/analysis messages. Final alternate replies are clearly marked and placed after the main transcript.
2. On 401/403, try a bounded read of the current browser session and one authenticated request without storing or exporting tokens. No account listing, background crawling or other conversations.
3. When API access is unavailable, scan the visible DOM and scroll a bounded conversation container. This is explicitly marked as **potentially incomplete**, rather than silently claiming the entire history.

## Scope and limits

The adapter targets /c/, /g/.../c/, /share/ on chatgpt.com and chat.openai.com. It prefers the current conversation/share response and falls back to visible DOM when that request fails. No account-wide listing, hidden reasoning, raw API dump, or credential persistence. A short-lived token may be read from the existing session only after a failed direct request, and is never exported. Only user messages and explicit final assistant messages are archived from the API; the DOM fallback reads visible messages. Hidden reasoning is never exported. The opened branch does not depend on visible message IDs. Alternative final replies are recorded separately; workspaces or API versions with denied access fall back to DOM.

Shared registry and ZIP writer apply to DOM/HTML-based adapters, not arbitrary Markdown API payloads. Explicit file links and image URLs only; non-link file cards, expired sandbox references and blob URLs revoked during scrolling may be unavailable. No permission expansion or automatic login. Cross-origin requests omit credentials, redirects are refused, fetches bounded by 15s/resource, 32 MiB/file, 96 MiB aggregate, 200 references. No resource download requests during clipboard export; current-conversation read may still occur. Downloaded images/files are stored under resources/; SHA-256 deduplication; unavailable resources are reported. HTML output is sanitized and static; ChatGPT and Readability have rich HTML, other adapters use escaped text until migrated. No remote scripts.

## Verification

Synthetic 80-message conversation graphs with a virtualized viewport, identity mismatch, hidden/tool/analysis channels, branch handling, DOM fallback, ZIP and resource deduplication. Live Personal, Business, public links and actual Chromium/Firefox/Orion need separate verification. No assertion of full live compatibility until tested.

## Modern conversation API and completeness (3.13.0)

ChatGPT may use `/backend-api/conversations/{id}?num_turns=100` and return a chronological `messages[]` with `page_info`. A response advertising `has_previous_page: true` is **not complete**. The exporter repeatedly requests `before=page_info.start_cursor`, prepends older pages, deduplicates overlapping message IDs, and refuses duplicate cursors, missing pages or oversized data. The older singular `/backend-api/conversation/{id}` with `mapping/current_node` remains a compatibility fallback.

A successful modern capture has no unsatisfied older-page cursor. If the private endpoint is unreachable, the bounded DOM sweep may produce an explicitly **partial** transcript. Popup status and saved warnings must disclose this. API endpoints are undocumented and subject to change; the exporter never enumerates the user's other conversations.

See [format research](https://github.com/ThierryAbalea/chatgpt-conversation-export/blob/main/docs/format.md), along with [ChatGPT Export](https://github.com/thekester/chatgpt-export) (MIT, adapted in this repository).

## DeepSeek — DOM conversation adapter

The adapter recognizes HTTPS `/a/chat/s/<id>` and `/share/<id>` on `chat.deepseek.com`. It uses the common bounded two-direction conversation sweep and stable virtual-list row keys when available. It never requests another chat, account state, credentials, React internals or raw conversation responses. Only rendered prompt/final-answer blocks are exported; thinking containers, tools, controls, navigation, hidden content and draft inputs are excluded. Results have an explicit completeness warning and unknown authoritative total. Stable-key windows fill interior holes rather than appending all unseen rows to an end; reordered or edited IDs signal uncertainty. The public selector references are [AI-Conversation-Exporter](https://github.com/123tervil/AI-Conversation-Exporter) and [DeepSeek user-message renderer](https://github.com/NIyueeE/deepseek-user-message-renderer); only DOM markers are reused as factual interface observations, not their code. Tests use synthetic messages, public-share markup, repeated prompts, virtual ordering, exclusions and installed extension lazy loading. Authenticated and public-share live acceptance remains open.

## Bounded conversation response reading

ChatGPT and Claude share an incremental UTF-8 response reader. The limits apply to decoded network bytes, including chunked/incorrectly advertised responses, before joining or parsing JSON. ChatGPT: 16 MiB per response, 64 MiB total paginated response bytes, 256 KiB for the current-session response; Claude: 32 MiB for the selected tree. Abort cancels the reader, and HTTP failures/replaced retry responses are discarded. Over-budget or interrupted ChatGPT continuation fails without producing a partial success; Claude falls back to the visible conversation and reports unknown completeness. These bounds are input limits, not a claim of constant memory or live performance.

The lightweight `conversation-catalog.ts` module is shared by the five conversation adapters and the integrations list. It contains only public provider names, IDs and canonical HTTPS origins, with no parser imports or account state. A registry parity test detects drift. Conversation URL recognition and the ChatGPT API entry point reject noncanonical ports, lookalike domains and credential-bearing URLs. Unknown DOM totals remain unknown in progress as well as export metadata.

### Optional TOON export

Select TOON for structured input to an AI when many records repeat the same
fields. JSON remains the compatibility format; TOON is not a replacement for
backup or machine interoperability. Token savings depend on data shape and
tokenizer, particularly for nested or heterogeneous records. The extension
uses the pinned reference encoder locally, without an external service.

Collection files use a versioned `dowloaders-toon-paged-v1` envelope:
`header` retains collection metadata; `batches` contains ordered records grouped
by `key` (for example `products` and `sellers`). Concatenate `rows` for each
key in order. `countManifest` reports expected and emitted record counts;
`qualityCoverage` is separate and is not an assertion of live field accuracy.
Single document and synchronous exports use ordinary TOON objects.
