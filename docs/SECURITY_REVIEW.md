# Security review summary (2026-12-02)

Method: manual review of all of `src/`, an automated scan for risky APIs, `npm audit`, and an **independent read-only review by a separate agent** (findings below). Not a third-party penetration test.

## Checked and fine

- No iframes, proxy, `webRequest`/`declarativeNetRequest`; CSP/X-Frame-Options are never touched (e2e proves an `X-Frame-Options: DENY` + `frame-ancestors 'none'` page renders top-level).
- No `eval`, `new Function`, `innerHTML`, `dangerouslySetInnerHTML` in extension pages; no network APIs (the one `fetch` on a `data:` URL was replaced by local decoding). No external URLs are loaded by code.
- Permissions minimal (`debugger`, `sidePanel`, `storage`, `tabs`; no host permissions/content scripts), each justified in docs/PERMISSIONS.md.
- Messages: only the extension's own pages are answered (`sender.id` + URL prefix); `parseRequest` strictly validates (integer tab ids, enums, rejects unknown keys, clamps sizes); untrusted stored data goes through `sanitizePreferences`; `validateDeviceProfile` never throws on hostile input.
- URLs: only http(s) accepted for navigation; restricted/Web Store/`chrome://`/`file://` rejected at start, navigate and on tab URL change.
- Wrong-tab / duplicate-session protection: explicit tab ids, per-tab queue, idempotent start, verified ownership on rehydration.
- Privacy: no credentials, cookies, page storage or history read; audit results and screenshots stay in memory and are only written when the user clicks download.
- `npm audit`: 0 vulnerabilities. No secrets in the repository.

## Findings from the independent review and their status

| #     | Severity | Finding                                                                                                                    | Status                                                                                     |
| ----- | -------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 1     | High     | After "Compare", highlights could point at the wrong elements (page keeps the element list of the last audit)              | **Fixed**: unfolded audit now runs last so indexes match the shown result                  |
| 2     | Medium   | `settle()` awaited `requestAnimationFrame`, which never fires in a hidden tab, blocking the per-tab queue                  | **Fixed**: bounded to 1.5 s                                                                |
| 3     | Medium   | Markdown report injection through page-controlled strings (title, selector, snippet)                                       | **Fixed** + regression test (`tests/unit/audit.test.ts`)                                   |
| 4     | Medium   | Hinge finding suppressed when another finding already covered the element                                                  | **Fixed** (independent bookkeeping)                                                        |
| 5     | Medium   | First `apply` in `withTemporaryConfig` was outside `try/finally`                                                           | **Fixed**                                                                                  |
| 6     | Low-Med  | Worker crash between `attach` and persist could orphan a debugger session (speculative)                                    | **Open**: recoverable by stopping from Chrome's banner/reload; tracked as a hardening item |
| 7     | Low      | On external detach the in-page overlay cannot be removed until reload                                                      | **Open / documented**                                                                      |
| 8     | Low      | DOM clobbering (`<input name=tagName>`) could abort the audit                                                              | **Fixed**: per-element isolation + e2e fixture                                             |
| 9     | Low      | Panel briefly showed the previous tab's session after a tab switch                                                         | **Fixed**                                                                                  |
| 10    | Low      | Old audit results remain after navigation in the same tab                                                                  | **Open** (labelled with the audited device/state; re-run to refresh)                       |
| 11    | Low      | Keyboard shortcut failures only logged                                                                                     | **Open**: no UI surface for command errors yet                                             |
| 12-13 | Low/nit  | Re-apply on error, shadow DOM/iframe content not audited, custom profile extra keys, attribute collision of overlay marker | **Open / documented** (shadow DOM and iframes are not audited)                             |

No known critical or high-severity issue remains open. Findings 6, 7, 10, 11 are recorded as known limitations.
