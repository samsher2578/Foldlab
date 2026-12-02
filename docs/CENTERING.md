# Viewport placement: root cause and what Chrome allows

**Status: native centering of the emulated viewport is NOT possible from a Chrome extension.** Foldlab ships the best supported alternatives (measured Fit, fixed zoom modes, opt-in "Fit window", honest reporting) instead of a misleading workaround. This page records how that conclusion was reached.

## Symptom (0.1.0)

After **Start**, the emulated page sat against the left edge of the tab with a large empty area to its right.

## Root cause

`Emulation.setDeviceMetricsOverride` does not place a "device frame" inside the tab. It resizes the tab's view to the emulated size and Chrome anchors that view at the **top-left** of the content area. In Chromium (`content/browser/devtools/protocol/emulation_handler.cc`, read 2026-12-02):

- `width`/`height` → `WebContents::SetDeviceEmulationSize(...)` (the view size). Nothing positions it.
- `positionX`/`positionY` → `params.view_position`, i.e. the emulated **`window.screenX/screenY`** (and the call is rejected unless the point is on the emulated screen: _"View position should be on the screen"_). It does not move the rendered page.
- `viewport {x,y,width,height,scale}` → `viewport_offset/viewport_scale`: pans/zooms **inside** the page ("zoom to rect"); it also resizes the view to the rectangle. Offsets cannot push the page right.
- `scale` → visual scale only (what Foldlab uses for Fit and zoom modes).

Chrome DevTools itself centers the emulated device because its frontend is privileged: it calls `DevToolsWindow::SetInspectedPageBounds(rect)` (`chrome/browser/devtools/devtools_window.cc`) to lay the inspected tab out inside its own UI. No `chrome.*` extension API exposes anything equivalent, and `Page`/`Browser` CDP domains available to `chrome.debugger` cannot move the view.

## Experiments (real headful Chrome for Testing, OS-level screenshots)

| Experiment                                                             | Result                                                                                                                                      |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `setDeviceMetricsOverride` 400×700, no scale                           | Page at top-left; remaining area is Chrome's neutral dark fill                                                                              |
| + `positionX: 300`                                                     | Rejected (`View position should be on the screen`)                                                                                          |
| + `viewport {x:-300,…}`                                                | Page content stays at the left; no shift                                                                                                    |
| + `scale: 0.8`                                                         | Content scaled, still top-left; area to the right is the **page's own canvas background** (white on white pages), not Chrome's neutral fill |
| Scripts: `tests/visual/centering.mjs`, `tests/visual/before-after.mjs` | Real-Chrome scripts; their OS screenshots were removed from the repository in 0.3.0 because they captured the desktop.                      |

The neutral background cannot be chosen: it is Chrome's fill when the view is smaller than the area, or the page's own background when scale < 1. Foldlab does **not** inject margins/transforms/styles into the page to fake it.

## What Foldlab does instead

1. **Accurate Fit scale.** Fit scales the emulated viewport to the _real_ available area so nothing is clipped. The area is measured **without ever looking at the emulated page**: the side panel (never emulated) reports its own size and the window size; the real tab area is `windowWidth − panelWidth − kW` × `panelHeight + kH`, with `kW/kH` calibrated once, while the tab is un-emulated and after Chrome's debugging bar has settled (the bar shrinks the tab by ~48 px but not the side panel). Window/side-panel resizes re-fit (debounced, only a metrics override is re-sent, jitter < 2 px ignored). Selecting **Fit** again re-measures explicitly (e.g. after dismissing the bar).
2. **Viewing modes** Fit / 100% / 75% / 50% / custom 25–150%: visual `scale` only; CSS viewport, DPR and screenshots are unchanged.
3. **Auto-fit window / Fit window to device** (on by default in this release, with an Auto toggle; also a manual button). The window is resized to the page and **centered on the screen it is on** (secondary displays included; re-centered with the size Chrome actually gave if it clamps): resizes the browser window so the tab area equals the scaled viewport (original bounds restored on Stop or via the restore button). Wide/landscape devices end up exactly filling the area. It is clamped to the screen and reports honestly when Chrome refuses: with the side panel docked Chrome enforces a **minimum window width** (≈790 px in the tested build, i.e. ≈406 px of page area), so a very narrow device (e.g. Flip portrait ≈257 px wide at Fit) keeps some blank space, and the panel tells you how many pixels.

## Visual verification (real Chrome for Testing 159, docked side panel, 2026-12-02)

| Scenario                             | Result                                                                                                                               |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| Surface Duo spanned/landscape at Fit | Page touches both left/right edges (height-limited scale), no blank area                                                             |
| Pixel 9 Pro Fold, Fold5 + Fit window | Window resized; page area equals scaled viewport, no blank area                                                                      |
| Flip5 portrait + Fit window          | Page height fills the area; Chrome's minimum window width leaves blank space to the right (reported in the panel). **Not centered.** |
| Window resize 1000×700 / 1500×900    | Scale recomputed (54% → 56%) from the new geometry; no stale value                                                                   |
| Zoom 100/75/50                       | Scale changes, CSS viewport and DPR unchanged                                                                                        |

Not verified: dragging the side-panel edge (no safe way to automate it; the same geometry path as window resizing), branded Chrome 158 (cannot load unpacked extensions through automation), real mouse/touch hit-testing under scaling (OS-level input injection would require granting Accessibility; CDP-injected input hangs in this automation environment even at 100%). See TESTING_REGISTER.md → Manual verification.
