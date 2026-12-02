# Testing register

All results are from actual runs on 2026-12-02 (macOS, Node 24, Playwright 1.65, Chromium `chromium-1255` = Chrome for Testing 159). Branded Chrome 158 is installed on the dev machine but cannot load unpacked extensions through automation (flag removed in Chrome 137+).

## Automated gates (reproduce with `npm run test:all`)

| Gate                                                                        | 0.2.0 result                                                    |
| --------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `tsc --noEmit` (strict)                                                     | pass                                                            |
| `eslint .`                                                                  | pass (0 errors, 0 warnings)                                     |
| `prettier --check .`                                                        | pass                                                            |
| Vitest unit + integration (simulated CDP)                                   | **107 / 107 pass** (8 files)                                    |
| Playwright e2e (built extension, real `chrome.debugger`, headless Chromium) | **36 / 36 pass**                                                |
| Production build                                                            | pass                                                            |
| `npm audit`                                                                 | 0 vulnerabilities                                               |
| Release zip                                                                 | `release/foldlab-0.2.0.zip` (integrity checked with `unzip -t`) |

0.1.x for comparison: 74 unit/integration, 26 e2e.

## 0.2.0 coverage map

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

## Real websites (docs/COMPATIBILITY.md)

11 PASS, 1 LIMITED (adidas HTTP 403 to headless Chromium), 0 FAIL, including **https://brandemic2027.webflow.io/portfolio/freakins** (HTTP 200, Webflow detected, mobile layout on Flip8, desktop layout on Duo spanned; device sweep with screenshots), YouTube, Wikipedia, GitHub, Google, Webflow.com, Client-First, localhost, local Basic-auth, local `X-Frame-Options: DENY` fixtures.

## Findings made by testing (all fixed unless noted)

Carried from 0.1.x: hydration race, `getTargets().attached` is not ownership, layout-viewport expansion, validator robustness, Markdown injection, DOM clobbering, etc. New in 0.2.0: stale/uncalibrated host viewport (debugging bar), window-fit scale clamping, custom-zoom control collapsing to a preset, header overflow at 280 px, UA-banner overflow at 280 px, Duo 2 spanned size missing the hinge gap in CSS, `validateDeviceProfile` must tolerate `cssSource`.

## Manual verification required (not automatable here)

- [ ] Real mouse/touch hit-testing at 50/75% scale in branded Chrome (CDP-injected input hangs in this automation environment even at 100%, so it could not be tested; Chromium applies the same transform DevTools device mode uses).
- [ ] Dragging the side-panel edge (same geometry path as window resizing, which was verified).
- [ ] Side panel opened from the toolbar icon in branded Chrome 158; keyboard shortcuts Alt+Shift+F/G/R; Chrome's debugging bar Cancel button.
- [ ] Dismissing the debugging bar then selecting Fit (unit-tested; not clicked in real Chrome).
- [ ] Fit window on multi-monitor setups and with a maximized window (refused with a message by design; message path unit-tested).
- [ ] Device specs still `estimated` (docs/DEVICE_INVENTORY.md).

## Known unresolved

See docs/KNOWN_LIMITATIONS.md (centering limitation, tri-fold partial emulation, open low-severity review items).
