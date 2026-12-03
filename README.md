# Foldlab

Test your website on foldable phones and dual-screen devices **in a real Chrome tab**.

Foldlab uses Chrome's debugger API and the Chrome DevTools Protocol (CDP) to emulate a device on the tab you are already looking at. Your site stays a normal top-level document: cookies, sign-in sessions, `localhost`, staging sites and pages that forbid iframes (`X-Frame-Options`, CSP `frame-ancestors`) all work, because Foldlab never embeds, proxies or rewrites anything.

```
Side panel (React)  ->  Service worker  ->  chrome.debugger  ->  CDP  ->  your real Chrome tab
```

Everything runs locally. No backend, no analytics, no remote code. See [PRIVACY_POLICY.md](PRIVACY_POLICY.md).

## Install (load unpacked)

Requires Chrome 120+ (side panel). Version 0.5.0. Foldable posture/segment emulation additionally needs a Chrome that supports `devicePosture` / `displayFeature` in `Emulation.setDeviceMetricsOverride`; Foldlab detects this at runtime and disables what is unavailable.

```bash
npm install
npm run build
```

1. Open `chrome://extensions`, enable **Developer mode**.
2. Click **Load unpacked** and choose the `dist/` folder.
3. Pin Foldlab and click its icon to open the side panel.

Or install the packaged build: `npm run package` writes `release/foldlab-<version>.zip` (the format the Chrome Web Store expects).

## Use

1. Open the website in a normal tab (use Chrome's own address bar and reload button).
2. Tap a breakpoint tag (**Mobile / Fold / Tab / Desktop**) for popular devices, or open the **device picker** (search `Fold7`, `Z Flip 7`, `Duo`, `pixel pro fold`…; filter by Released / Custom / Conceptual / Book / Flip / Dual-screen / Tri-fold / ★ Favorites; recents on top; newest first).
3. Press **Start**. Chrome shows its "started debugging this browser" bar; this is required by the debugger API (info icon in the panel explains it).
4. Use **Unfolded / Half-folded / Folded**, **Portrait / Landscape** (or the rotate button) and the **viewing mode**: Fit (default), 100%, 75%, 50% or custom. Zoom is visual only: the page still sees the full CSS viewport and DPR.
5. Foldlab **never resizes or moves your browser window** unless you ask: an optional "Fit window" mode lives under **Advanced emulation → Browser window** (off by default; the original size/position come back on Stop; fullscreen windows are left alone). See "Placement" below.
6. Advanced emulation: touch, user agent, custom size/DPR, auto-reload, device details, custom devices. Then Layout audit, Screenshots and Help.
7. **Stop** (or close the tab, or press Chrome's Cancel on the bar) clears every override and detaches.

Switching device, fold state or orientation re-applies metrics only; **the page is not reloaded** and keeps its state. When the user-agent class differs from what the page loaded with, a one-line **Reload** hint appears (it clears after a load and does not return when you merely switch devices). Auto-reload is opt-in.

### Placement: why the page is not centered

Chrome anchors the emulated view at the top-left of the tab and gives extensions no way to move it; DevTools can center only because it is privileged. Foldlab never fakes it with injected margins or transforms. Instead: **Fit** scales to the real browser area (measured from the side panel's geometry, re-fitted on window/panel resize); wide and landscape devices therefore fill the width; the optional, opt-in **Fit window** shrinks the window to the page and centers it on the screen, limited by Chrome's minimum window width with the side panel docked, and it never leaves fullscreen. Details and experiments: [docs/CENTERING.md](docs/CENTERING.md).

### Keyboard shortcuts (change at `chrome://extensions/shortcuts`)

| Default     | Action                                                            |
| ----------- | ----------------------------------------------------------------- |
| Alt+Shift+F | Start / stop simulation on the active tab (uses your last device) |
| Alt+Shift+G | Cycle unfolded / half-folded / folded                             |
| Alt+Shift+R | Rotate                                                            |

### Screenshots

Open **Screenshots**, choose what to capture and how big to export it, then **Take screenshot**:

- **Capture**: current viewport, unfolded, folded, both folded and unfolded, or full page (scrolls the page once to load lazy content, restores your scroll position, and flags a truncated result for very long pages).
- **Export size**: 1× (CSS viewport size, the default), 2×, Native (the simulated device pixel ratio) or Custom (a width in px or a scale). The output size and an estimated file size are shown before you capture; an output larger than the captured pixels is flagged **Upscaled** (it enlarges the image but adds no detail).
- **Format**: PNG, JPEG or WebP (quality slider).

Foldlab captures once at the device's native resolution and resamples locally; it never changes the simulated viewport or DPR to hit a size. Screenshots contain the page content only. They stay in the panel's memory (limit: 12 items / 192 MB; oldest are removed with a notice) and are never uploaded. Each card offers Preview (zoom, fit, actual size), Download, Copy, Delete, **Set as baseline** and **Set as comparison**; tick several cards to download a ZIP. The comparison view offers side-by-side, slider, overlay and (for equal-size captures) a difference view, which shows a visual difference only, not a confirmed defect.

## What "half-folded" and "posture" mean here

Chrome's CSS `device-posture` media feature only has two values: `continuous` and `folded`. Foldlab maps:

| State                                    | Display                  | Browser posture | Viewport segments                                      |
| ---------------------------------------- | ------------------------ | --------------- | ------------------------------------------------------ |
| Unfolded (continuous panel)              | main                     | `continuous`    | 1                                                      |
| Unfolded (dual-screen, e.g. Surface Duo) | main (both screens)      | `continuous`    | 2, with the real hinge gap                             |
| Half-folded                              | main                     | `folded`        | 2, split at the fold line (no gap for flexible panels) |
| Folded / closed                          | cover (or single screen) | `continuous`    | 1                                                      |

The **device diagram** in the panel is a schematic of proportions, hinge and segments. It is **not** a rendering of your site (that happens in the real tab) and it is not a physical folding animation. Real-world hinge angles, tent/tabletop sub-postures, crease distortion and OEM UI are **not** simulated.

## Layout audit

Findings are labelled **measured** (geometry/computed-style facts at the current scroll position) or **heuristic** (patterns that may or may not be a problem). Checks: horizontal overflow, elements outside the viewport, fixed `min-width`, clipped text, small touch targets (WCAG 2.2 SC 2.5.8, 24 px), large fixed bars, controls/text under a hinge gap (error/warning) or fold line (info/warning), folded-vs-unfolded differences, and optional Webflow diagnostics (navbar collapse, grid columns). Off-canvas menus, intentional scroll containers, hidden and screen-reader-only content are excluded. Highlights are a removable, non-interactive overlay; your site's source is never modified. Reports download as Markdown or JSON, locally.

> Chrome's mobile emulation **expands the layout viewport** when content overflows, so `window.innerWidth` can exceed the simulated width on overflowing pages. The audit therefore measures against the _simulated_ viewport, and reports both numbers.

## Development

| Command                                 | Purpose                                                                                                          |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                           | Rebuild `dist/` on change (reload the extension in `chrome://extensions`)                                        |
| `npm run build`                         | Typecheck + production build into `dist/`                                                                        |
| `npm run package`                       | Build + `release/foldlab-<version>.zip`                                                                          |
| `npm test`                              | Unit + integration tests (Vitest, simulated CDP)                                                                 |
| `npm run test:e2e`                      | Build, then Playwright end-to-end tests against the built extension in real Chromium with real `chrome.debugger` |
| `npm run lint` / `npm run format:check` | ESLint / Prettier                                                                                                |
| `npm run test:all`                      | Typecheck, lint, unit/integration, e2e                                                                           |
| `node tests/compat/run.mjs`             | Real-world site compatibility run (needs network; writes `docs/compat-results.json`)                             |

Playwright needs a Chromium that still honours `--load-extension` (branded Chrome 137+ removed it): run `npx playwright install chromium` once.

See [CLAUDE.md](CLAUDE.md) for architecture and rules, [DECISIONS.md](DECISIONS.md) for the reasoning, [TESTING_REGISTER.md](TESTING_REGISTER.md) for results, [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md) for the website matrix.

## Troubleshooting

| Symptom                                                        | Cause / fix                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start is disabled; "Chrome does not allow debugging this page" | `chrome://`, Web Store, extension pages and `file://` cannot be debugged. Open an http(s) page with Chrome's address bar.                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| "Another debugger is already attached"                         | Another extension or a DevTools client holds the tab exclusively. Close it and press Start again.                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Banner "started debugging this browser"                        | Chrome's own notice (not Foldlab's); an extension cannot hide it. Click the **×** on the bar to dismiss it for that tab (debugging continues; then select **Fit** again to re-measure). To hide it for good, double-click `scripts/open-chrome-without-debug-bar.command` (it asks first, quits Chrome, and reopens it with Chrome's `--silent-debugger-extension-api` switch). Caveat: the switch hides the notice for **every** extension that uses the debugger, so use it only with extensions you trust; opening Chrome normally brings the notice back. |
| Mobile site not served                                         | Reload once after Start so requests carry the mobile user agent.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Posture/segment CSS not reacting                               | Only the visible tab evaluates `device-posture`; switch to the tab. Half-folded is disabled if your Chrome rejects posture emulation (the panel says so).                                                                                                                                                                                                                                                                                                                                                                                                     |
| Page looks smaller than the device                             | "Fit to tab" scales the emulated viewport down to fit your window (the page still sees full device CSS pixels). Untick it for 1:1.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| DevTools device mode conflicts                                 | DevTools and Foldlab share the tab's emulation state; the last writer wins and Stop clears device overrides. Don't use both at once.                                                                                                                                                                                                                                                                                                                                                                                                                          |

## Known limitations

See [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). Permissions: [PERMISSIONS.md](PERMISSIONS.md). Store status: [STORE_READINESS.md](STORE_READINESS.md). Updating without losing settings: [docs/UPDATING.md](docs/UPDATING.md). Device list and sources: [docs/DEVICE_INVENTORY.md](docs/DEVICE_INVENTORY.md).
