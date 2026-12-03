# Foldlab: development rules and architecture

Foldlab is a Chrome MV3 extension that simulates foldable/dual-screen devices on **real, top-level Chrome tabs** via `chrome.debugger` + CDP. Greenfield project; no external services.

## Non-negotiable rules

- NEVER render target sites in an iframe. NEVER proxy. NEVER remove/bypass CSP or X-Frame-Options. NEVER disable browser security.
- No paid APIs, backend, remote hosted code, analytics or telemetry. All logic is local.
- Minimal permissions (`debugger`, `sidePanel`, `storage`, `tabs`; no host permissions, no content scripts). Any new permission needs an entry in `PERMISSIONS.md` and `DECISIONS.md`.
- No placeholder features. A feature is only "working" when a test (or a documented manual check) proves it. Do not fabricate results; record real ones in `TESTING_REGISTER.md`.
- No silent failures: errors are surfaced in the UI or logged with `console.error`. Never `catch {}` around something that hides a real failure (only for best-effort cleanup, with a comment).
- Do not hide Chrome's debugging banner. Preserve cookies/storage/auth of the tested page.
- Device data: never invent values. Unknown = `estimated`/`unverified`. Keep physical resolution and CSS viewport distinct.

## Architecture

```
src/
  sidepanel/    React UI (App.tsx, hooks.ts, api.ts, styles.css). Talks to the worker ONLY via runtime messages;
                reads session state from chrome.storage.session (source of truth) and prefs from storage.local.
  components/   Presentational pieces (DevicePicker, DevicePreview diagram, AuditPanel, ScreenshotPanel, PreviewDialog, ComparePanel, Onboarding, ...)
  background/   Service worker: index.ts (listeners, sender check), handler.ts (request -> manager), validate.ts (strict parsing)
  emulation/    geometry.ts (side-panel -> tab area math, window fit), resolve.ts (PURE: profile+config -> CDP params), commands.ts (param builders, UA), engine.ts (attach/apply/stop),
                manager.ts (per-tab sessions, queue + coalescing, persistence, rehydration), transport.ts (CdpTransport abstraction), errors.ts
  devices/      data.ts (compact rows), profiles.ts (builder), types.ts, validate.ts (+ custom builder), search.ts (aliases, filters, grouping), registry.ts
  audit/        injected.ts (self-contained functions serialised into the page), runner.ts, summary.ts, report.ts, types.ts
  screenshots/  capture.ts (native viewport + full-page capture), export.ts (size math, resample/encode), gallery.ts (limits, eviction), compare.ts + compare-render.ts, zip.ts, image-info.ts
  storage/      preferences.ts (sanitising load/save)
  types/        messages.ts (typed protocol)
tests/{unit,integration,e2e,fixtures,compat,poc,visual}   (visual = headful real-Chrome scripts that use screencapture; not part of CI)
```

Key invariants:

1. **One debugger per tab, per-tab serialisation.** All work for a tab goes through `SessionManager.enqueue` (promise chain). Rapid `update` calls coalesce to the newest desired config.
2. **Every command carries an explicit tabId** from a validated request; the manager checks it against its session map. Never use "current tab" implicitly.
3. **State is persisted** in `chrome.storage.session` after every change so a suspended worker can `hydrate()`. Hydration is a single shared promise (concurrent callers must wait for it) and verifies the debugger is _really_ ours by probing with `Runtime.evaluate` (`getTargets().attached` is true for ANY client, so never use it for ownership).
4. **Restoration is mandatory.** `engine.stop` runs every restore step even if one fails, then detaches; `manager.stop` first removes the in-page overlay. Temporary state changes (`withTemporaryConfig`) restore in `finally`.
5. **Foldable emulation** goes through `Emulation.setDeviceMetricsOverride({displayFeature, devicePosture, ...})`. The dedicated `setDevicePostureOverride`/`setDisplayFeaturesOverride` commands are only a fallback (the latter showed no observable effect in our Chromium test build).
6. **Audit functions are serialised with `Function.prototype.toString`** and must stay fully self-contained (no imports/module references). Verified through the built bundle in e2e.
7. The audit measures against the **simulated** viewport (`opts.viewport`), not `innerWidth`/`clientWidth`, because mobile emulation expands the layout viewport on overflow.
8. Inputs are never trusted: messages (`background/validate.ts`), stored prefs (`sanitizePreferences`), custom profiles (`validateDeviceProfile`, which must never throw).
9. **Never measure the emulated page for layout decisions.** The browser area comes from the side panel geometry (`emulation/geometry.ts`), calibrated after Chrome's debugging bar settles; `scale` is purely visual and never changes CSS viewport/DPR. Do not inject margins/transforms into pages to "center" them (impossible natively: docs/CENTERING.md).
10. **Device data separates physical and CSS verification** (`physicalSource`, `cssSource`). Never mark CSS values verified because the physical resolution is documented. Tri-folds are `emulation: 'partial'`.
11. UA reload hints are class-based (`loadedUaClass`); window resizes made by Foldlab are remembered in `windowRestore` and always restored on Stop.
12. No `dangerouslySetInnerHTML`, `innerHTML` with data, `eval`, or `new Function` in extension pages. Page-derived strings (selectors, text) are rendered as React text and escaped in Markdown reports.
13. **Screenshots are captured at native resolution once and resampled locally** (`screenshots/export.ts`); never change the simulated viewport/DPR to export a different size. Alternate fold states go through `SessionManager.withTemporaryStates` (restores config and scroll in `finally`) and the handler's per-tab capture lock. The gallery lives in panel memory only (`sidepanel/useGallery.ts`, limits in `screenshots/gallery.ts`, object URLs always revoked).
14. **Never resize or move the user's window unless they opted in** (`autoFitWindow`, default off) and never exit fullscreen.
15. Devices carry `availability` (released/conceptual) and optional `releaseEvidence`; never present third-party-only releases as manufacturer-confirmed.

## Commands

`npm run build | test | test:e2e | lint | package` (see README). Always run `npm run test:all` before declaring work done. After editing audit code or the injected script, rebuild before e2e (tests load `dist/`).

## Versioning

Every change that reaches the user gets a new version (package.json, package-lock.json, public/manifest.json, tests/e2e/core.spec.ts, README, CHANGELOG), then `npm run package`.

## Testing notes

- e2e launches Playwright Chromium (`channel: 'chromium'`) with `--load-extension=dist`; branded Chrome 137+ ignores that flag. Use `viewport: null` (Playwright's own viewport emulation shares the page's emulation state with the extension).
- The panel is opened as a normal tab with `?tabId=<id>` (test surface for the side panel; real use is the side panel).
- Only visible tabs evaluate the `device-posture` media query: tests `bringToFront()` before measuring.
