# Testing register

All results are from actual runs on 2026-12-02 (macOS, Node 24, Playwright 1.65, Chromium `chromium-1255` = Chrome for Testing 159). Branded Chrome 158 is installed on the dev machine but cannot load unpacked extensions through automation (flag removed in Chrome 137+).

## Automated gates (reproduce with `npm run test:all`)

| Gate                                                                        | 0.3.0 result                                                                                                                          |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `tsc --noEmit` (strict)                                                     | pass                                                                                                                                  |
| `eslint .`                                                                  | pass (0 errors, 0 warnings)                                                                                                           |
| `prettier --check .`                                                        | pass                                                                                                                                  |
| Vitest unit + integration (simulated CDP)                                   | **131 / 131 pass** (9 files)                                                                                                          |
| Playwright e2e (built extension, real `chrome.debugger`, headless Chromium) | **48 / 48 pass**                                                                                                                      |
| Production build                                                            | pass                                                                                                                                  |
| `npm audit`                                                                 | 0 vulnerabilities                                                                                                                     |
| Release zip                                                                 | `release/foldlab-0.3.0.zip` (`unzip -t` clean; extracted contents are identical to `dist/`)                                           |
| `dist/manifest.json`                                                        | version 0.3.0; permissions exactly `debugger`, `sidePanel`, `storage`, `tabs`; no host permissions, content scripts or `version_name` |

History: 0.2.0 = 112 unit/integration + 37 e2e; 0.1.x = 74 + 26.

## 0.3.0 QA results

Status per item: **passed** / **failed** / **blocked** / **untested** (nothing here is inferred; "passed" means an automated test or a recorded run did it).

| Requirement                                                                                                         | Status       | Evidence                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Export size math: 1x/2x/native/custom, DPR 1, 2, 3 and fractional, upscaled/limited flags, aspect ratio             | passed       | unit `screenshot-export.test.ts` (documented example 466x678 @3 -> 466x678 / 932x1356 / 1398x2034)                                                                            |
| Previewed size == downloaded file size, for PNG/JPEG/WebP, 1x/2x/native/custom width/custom scale (Fold5, 2.625)    | passed       | e2e `screenshots.spec.ts` (file headers parsed with `readImageInfo`; aspect ratio checked)                                                                                    |
| DPR 1 device: native == CSS size; 2x flagged Upscaled                                                               | passed       | e2e `screenshots.spec.ts` (custom 400x800 @1)                                                                                                                                 |
| Other DPRs in a real browser: Surface Duo 2.5, Fold5 2.625 at 100%/50% zoom, portrait and landscape                 | passed       | e2e `v02.spec.ts`, `features.spec.ts`. A **real-browser DPR 3 export was not run** (covered by unit math only)                                                                |
| Folded / unfolded / both captures; original fold state, orientation and viewport restored; capture failure restores | passed       | integration `handler.test.ts`; e2e `screenshots.spec.ts` (page width back to 690 after "both")                                                                                |
| Overlapping capture refused (`busy`); busy lock released after failure                                              | passed       | integration `handler.test.ts`                                                                                                                                                 |
| Full page: lazy-load sections, sticky header once, scroll position restored, cap + truncated flag                   | passed       | e2e `screenshots.spec.ts` (`long.html`); real sites: see below                                                                                                                |
| Screenshots contain only page content                                                                               | passed       | The capture is `Page.captureScreenshot` of the page clip (integration asserts the clip); e2e files have exactly the viewport size. Not visually diffed against browser chrome |
| Gallery: cards metadata, delete, clear-all confirmation, bulk ZIP (valid with `unzip -t`), memory eviction logic    | passed       | e2e `screenshots.spec.ts`, unit eviction tests. Object-URL revocation is by code review (not measurable in the test)                                                          |
| Preview dialog: zoom in/out, Fit, Actual size, close                                                                | passed       | e2e `screenshots.spec.ts`                                                                                                                                                     |
| Comparison: baseline/comparison indicators, side by side, slider, overlay, difference, swap, clear, export PNG      | passed       | e2e `screenshots.spec.ts`; difference disabled with a reason for folded vs unfolded                                                                                           |
| Copy to clipboard                                                                                                   | **untested** | The button is feature-detected; the clipboard write was not exercised in automation (needs a focused branded-Chrome panel)                                                    |
| Export settings persist across panel reloads                                                                        | passed       | e2e `screenshots.spec.ts`; migration from 0.2.x preferences (autoFitWindow reset) in unit `preferences` tests and e2e `v02.spec.ts`                                           |
| Window not resized by default; fullscreen is not exited and shows no warning with the opt-in auto-fit enabled       | passed       | e2e `screenshots.spec.ts` (headless window state `fullscreen`; **a real macOS fullscreen Space was not tested**)                                                              |
| Device library: availability/evidence flags, filters, 3 conceptual profiles, validation of every profile            | passed       | unit `devices.test.ts`, `geometry-search.test.ts`; e2e `v02.spec.ts` (filters)                                                                                                |
| Onboarding shown once, persisted, reachable from Help; Copy selector present; highlights removed on closing audit   | passed       | e2e `ux.spec.ts` (clipboard content of Copy selector **untested**)                                                                                                            |
| No horizontal overflow at 280/340/420/640 px, light + dark                                                          | passed       | e2e `features.spec.ts` (visual QA)                                                                                                                                            |
| Real branded Chrome (side panel from toolbar icon, shortcuts, debugging bar Cancel, real touch at scaled zoom)      | **untested** | Not automatable here (see manual list)                                                                                                                                        |

### Real websites, 0.3.0 run (docs/COMPATIBILITY.md, `docs/compat-results.json`)

11 **PASS**, 1 **LIMITED** (adidas: HTTP 403 to headless Chromium; no bot protection was bypassed), 0 failed. Includes **https://brandemic2027.webflow.io/portfolio/freakins** (HTTP 200, Webflow detected, full-page capture truncated at the 16,383 px cap, both-state capture ok, device sweep), YouTube (full-page equals the viewport: inner scroller), Wikipedia (full page 903x4250), GitHub, Google, Webflow.com, Client-First, localhost, local Basic-auth and `X-Frame-Options: DENY` fixtures. No password-protected Webflow staging site was available (**untested**).

### Findings made by testing in 0.3.0 (all fixed)

- Bulk-download e2e selected the wrong checkboxes (test bug); the ZIP writer itself was verified separately with `unzip -t`.
- The screenshots stylesheet had silently not been appended in the first build, so the new gallery was unstyled in the first e2e runs (found while producing the store screenshots; fixed, and the `.chip` class collision with the device picker was avoided by naming the badges `.tag`).
- The Help section initially duplicated the word "Screenshots" and broke text-based section lookups (renamed).
- The first store-screenshot composition tiled because it ran in the extension context with emulation state; scenes are now composed in a plain browser.

## 0.2.0 coverage map (still valid for the unchanged areas)

| Requirement                                                                                                                                                                                                                                          | Where verified                                                                                                                                                                        |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Centering investigation                                                                                                                                                                                                                              | Experiments in real headful Chrome + Chromium source reading: docs/CENTERING.md. **Result: native centering impossible; not reported as fixed.**                                      |
| Fit from measured area, calibration, no stale host viewport                                                                                                                                                                                          | unit `geometry-search.test.ts`; integration `zoom-geometry.test.ts` (calibration after infobar settles, resize/jitter/no-CDP, scale survives rotation/fold/device changes, remeasure) |
| Window fitting, restore, min-width reporting, screen clamp                                                                                                                                                                                           | integration `zoom-geometry.test.ts`; real Chrome `tests/visual/centering.mjs`                                                                                                         |
| Viewing modes never change CSS viewport/DPR; screenshots at device resolution at every zoom/rotation/posture                                                                                                                                         | e2e `v02.spec.ts`                                                                                                                                                                     |
| Every device appears in the picker; Surface Duo / Duo 2 discoverable; latest Samsung Flip; aliases; filters; favorites; recents; newest-first; keyboard/Escape; clear empty state; count                                                             | unit `geometry-search.test.ts` + e2e `v02.spec.ts`                                                                                                                                    |
| No duplicate ids; valid viewport/DPR; hinge geometry after rotation; unsupported postures; tri-fold partial labels                                                                                                                                   | unit `geometry-search.test.ts` (loops over all 78 devices)                                                                                                                            |
| Physical vs CSS verification rules                                                                                                                                                                                                                   | unit `devices.test.ts`                                                                                                                                                                |
| Essential controls visible without scrolling; no horizontal overflow at 280/340/420/640 px, light + dark; accessible names                                                                                                                           | e2e `v02.spec.ts`, `features.spec.ts` (visual QA)                                                                                                                                     |
| UA reload hint only when needed, once, cleared after reload, not repeated on device switch; compact debugger note; auto-reload opt-in                                                                                                                | integration + e2e `v02.spec.ts`                                                                                                                                                       |
| Migration from 0.1.x (fitToTab, favorites, recents, custom devices, theme)                                                                                                                                                                           | e2e `v02.spec.ts`                                                                                                                                                                     |
| Regression: native rendering, auth (Basic + cookies), X-Frame-Options page, redirects, SW suspension, multi-tab isolation, rapid switching (30 back-to-back updates), start/stop cycles, detach, audit, highlights, downloads, custom devices, prefs | e2e `core.spec.ts`, `features.spec.ts`                                                                                                                                                |

## Real Chrome (headful Chrome for Testing 159, real docked side panel)

Scripts `tests/visual/centering.mjs`, `tests/visual/before-after.mjs`; screenshots in `docs/screenshots/`. Findings that tests drove: (1) Chrome's debugging bar shrinks the tab by ~48 px but not the side panel, so calibration now waits for it to settle (bug found here: v0.2 first build clipped pages); (2) Fit window sized for 100% even when the screen forced a smaller scale (fixed); (3) Chrome's minimum window width limits narrow devices (now reported with the exact blank width).

## 0.2.0 additions

Real headful Chrome (real side panel, OS screenshots): iPhone Duo picked and simulated at 890×626 CSS with the window auto-fitted exactly and centered on the screen; Flip8 auto-fit hit Chrome's minimum window width (blank width reported, window re-centered with the size Chrome actually gave: fix verified by integration test, visual re-check pending below). Unit/integration/e2e: iPhone Duo registration, iOS UA (no client hints), folded cover orientation switch, centering on a secondary display with an offset origin, re-centering after Chrome clamps the size.

## Real websites, 0.2.0 run (superseded by the 0.3.0 run above)

11 PASS, 1 LIMITED (adidas HTTP 403 to headless Chromium), 0 FAIL, including **https://brandemic2027.webflow.io/portfolio/freakins** (HTTP 200, Webflow detected, mobile layout on Flip8, desktop layout on Duo spanned; device sweep with screenshots), YouTube, Wikipedia, GitHub, Google, Webflow.com, Client-First, localhost, local Basic-auth, local `X-Frame-Options: DENY` fixtures.

## Findings made by testing (all fixed unless noted)

Carried from 0.1.x: hydration race, `getTargets().attached` is not ownership, layout-viewport expansion, validator robustness, Markdown injection, DOM clobbering, etc. New in 0.2.0: stale/uncalibrated host viewport (debugging bar), window-fit scale clamping, custom-zoom control collapsing to a preset, header overflow at 280 px, UA-banner overflow at 280 px, Duo 2 spanned size missing the hinge gap in CSS, `validateDeviceProfile` must tolerate `cssSource`.

## Manual verification required (not automatable here)

- [ ] Clipboard: Copy on a screenshot and Copy selector paste correctly (branded Chrome).
- [ ] Real macOS fullscreen: window stays fullscreen with the opt-in fit enabled.
- [ ] Re-check the Flip8 re-centering visually after the 0.2.0 fix (code path covered by tests).
- [ ] Real mouse/touch hit-testing at 50/75% scale in branded Chrome (CDP-injected input hangs in this automation environment even at 100%, so it could not be tested; Chromium applies the same transform DevTools device mode uses).
- [ ] Dragging the side-panel edge (same geometry path as window resizing, which was verified).
- [ ] Side panel opened from the toolbar icon in branded Chrome 158; keyboard shortcuts Alt+Shift+F/G/R; Chrome's debugging bar Cancel button.
- [ ] Dismissing the debugging bar then selecting Fit (unit-tested; not clicked in real Chrome).
- [ ] Fit window on multi-monitor setups and with a maximized window (refused with a message by design; message path unit-tested).
- [ ] Device specs still `estimated` (docs/DEVICE_INVENTORY.md).

## Known unresolved

See KNOWN_LIMITATIONS.md (centering limitation, tri-fold partial emulation, open low-severity review items).
