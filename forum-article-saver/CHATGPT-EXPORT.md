# ChatGPT and shared resource export (draft)

## Research

- [thekester/chatgpt-export](https://github.com/thekester/chatgpt-export), MIT: inspected README, src/content.js and src/zip.js. It uses conversation/share endpoints, account-aware authorization, branch mapping, and a ZIP store writer. We use the architectural ideas only, not its code or token acquisition.
- [rashidazarang/chatgpt-chat-exporter](https://github.com/rashidazarang/chatgpt-chat-exporter), MIT: inspected README, src/extraction-engine.js, signed-in and public transcript fixtures. It uses virtualized scroll sweeps, role selectors, semantic math and attachment handling. Our implementation and synthetic tests are original; no copied code.

## Scope and limits

The adapter targets /c/, /g/.../c/, /share/ on chatgpt.com and chat.openai.com. It reads only the visible conversation DOM and optionally a single same-origin read request to the current conversation/share endpoint with existing browser credentials. No token discovery, account-wide listing, hidden reasoning, raw API dump, or session persistence. Only visible messages and explicit final assistant messages are accepted; visible reasoning summaries are retained if present in the rendered message. Alternative visible/final branches require an accessible mapping and matching visible message IDs. This may fail in Business or changed API versions, in which case DOM is used.

Shared registry and ZIP writer apply to DOM/HTML-based adapters, not arbitrary Markdown API payloads. Explicit file links and image URLs only; non-link file cards, expired sandbox references and blob URLs revoked during scrolling may be unavailable. No permission expansion or automatic login. Cross-origin requests omit credentials, redirects are refused, fetches bounded by 15s/resource, 32 MiB/file, 96 MiB aggregate, 200 references. No resource download requests during clipboard export; current-conversation read may still occur. Downloaded images/files are stored under resources/; SHA-256 deduplication; unavailable resources are reported. HTML output is sanitized and static; ChatGPT and Readability have rich HTML, other adapters use escaped text until migrated. No remote scripts.

## Verification

Synthetic DOM shapes for signed-in and share transcripts, formatting, role restrictions, branch handling, ZIP and resource deduplication. Live Personal, Business, public links and actual Chromium/Firefox/Orion need separate verification. No assertion of full live compatibility until tested.
