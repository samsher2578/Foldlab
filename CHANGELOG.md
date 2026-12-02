# Changelog

## 0.2.0 (2026-12-02)

Incremental update; the native CDP rendering architecture is unchanged.

### Viewport placement and fitting

- Investigated centering (docs/CENTERING.md): Chrome extensions cannot position the emulated view (`positionX/Y` only set `screenX/Y`; `viewport` pans inside the page; DevTools uses a privileged `SetInspectedPageBounds`). No fake centering is injected into pages.
- **Fit** now uses the real browser area, measured from the side panel's own geometry (never the emulated page), calibrated after Chrome's debugging bar settles; re-fits on window/side-panel resize with debounce and no redundant CDP commands. Fixes clipped pages caused by a stale host measurement.
- New viewing modes: Fit / 100% / 75% / 50% / custom 25–150% (visual scale only; CSS viewport, DPR and screenshots unchanged). Selecting Fit again re-measures.
- New opt-in **Fit window to device** (restored on Stop); reports Chrome's minimum-window-width limit instead of claiming success.

### Device library: 78 devices (was 28)

- Added Galaxy Fold, Z Fold2, Fold Special Edition (2024, Korea), Fold8, Fold8 Ultra, Z Flip, Flip 5G, Flip7 FE, Flip8, Galaxy Z TriFold, Pixel 10 / 11 Pro Fold, Find N5 / N6, Find N2 / N3 Flip, Razr 2019–2026 and Razr Fold, MIX Fold 1 / 4, MIX Flip 2, Honor Magic V / Vs / V5 / V6 / V Flip / V Flip2, Huawei Mate X / Xs / Xs 2 / X5 / X6 / X7, Pocket (P50 / S / 2), nova Flip / Flip S, Pura X, Mate XT / XTs / XT 2 (tri-folds).
- Verification is now tracked separately for **physical** and **CSS** values (`verified`, `physical-verified`, `css-verified`, `estimated`); a documented physical resolution never marks the CSS viewport verified. CSS viewports for Galaxy Z Fold5 / Fold6, Pixel 9 Pro Fold and Surface Duo now follow the Chrome DevTools device presets.
- Corrections: Huawei Mate X2 cover (1160×2700), Xiaomi MIX Flip panels (1224×2912 / 1392×1208), Surface Duo 2 spanned size, Fold6 / Pixel 9 Pro Fold CSS viewports.
- Tri-fold devices are labelled **partial emulation** (Chrome exposes at most one display feature per override).
- Not included: the Huawei Mate X8 (only pre-launch leaks found).

### UI

- Compact searchable **device picker** (manufacturer groups, type filters, favorites, recents, newest-first, aliases such as `Z Fold 7`, `Flip7`, `Duo`, count, selected indicator, keyboard navigation).
- Panel re-ordered: header, website, device, fold state, rotation + viewing modes, compact diagram + facts, collapsed Advanced / Audit / Screenshots / Settings. Icon buttons with tooltips; flatter styling.
- New SVG device illustrations (cover/main, orientation, posture, hinge gap only for real dual-screens, tri-fold, flexible fold line).
- Debugger explanation is an info icon plus a one-line dismissible note; the user-agent reload hint appears only when the UA class differs from what the page loaded with, clears after a load, never repeats on device switches, and has an opt-in auto-reload preference (off by default).

### Reliability

- Engine waits for Chrome's debugging bar before measuring; rescale sends only the metrics override; hydration unchanged and tested.
- Preferences migrate from 0.1.x (`fitToTab` → `zoom`); favorites, recents and custom devices are preserved.

### Tests

- 107 unit/integration tests and 36 Playwright e2e tests; real-Chrome visual scripts (`tests/visual/`); real-site run including brandemic2027.webflow.io.

## 0.1.0 (2026-12-02)

Initial release.

- Real-tab foldable/dual-screen simulation via `chrome.debugger` + CDP (metrics, DPR, mobile viewport, touch, touch-for-mouse, screen orientation, device posture, display features/viewport segments, user agent + client hints), with restoration on stop.
- Side panel UI: current website + URL navigation, device search/favorites/recents/custom devices, diagram, fold/posture/orientation controls, custom viewport/DPR, device info, audit, screenshots (+ A/B compare), settings, light/dark themes.
- 28 device profiles across 11 families: 16 verified against fetched pages (physical specs), 12 estimated; Huawei Mate X2 cover corrected to 1160x2700 (docs/DEVICE_DATA.md).
- Layout audit (overflow, outside-viewport, fixed min-width, clipped text, touch targets, fixed bars, hinge collisions, folded vs unfolded diff, optional Webflow diagnostics), highlights, Markdown/JSON reports.
- Screenshots: current / folded / unfolded at device resolution, local only.
- Per-tab sessions with queue + coalescing, rehydration after worker suspension, debugger-detach/tab-close handling, restricted-page detection.
- Keyboard shortcuts: Alt+Shift+F/G/R.
- Tests: 73 unit/integration, 25 Playwright e2e, real-site compatibility run.
