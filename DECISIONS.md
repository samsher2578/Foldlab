# Architectural decisions

## D-1 Real top-level tabs via `chrome.debugger` + CDP (no iframes, no proxy)

**Decision:** emulate devices on the user's actual tab with `Emulation.setDeviceMetricsOverride` etc.
**Why:** iframe/proxy simulators are blocked by `X-Frame-Options`/CSP, break cookies and auth, and tempt header stripping (explicitly forbidden). CDP emulation keeps the document top-level, so auth, localhost, staging and no-iframe sites work.
**Evidence:** Phase 0 PoC (`tests/poc/poc.mjs`) and e2e: a page served with `X-Frame-Options: DENY` + CSP `frame-ancestors 'none'`, basic-auth and cookie pages all render under emulation.
**Cost:** Chrome shows a debugging banner while attached. We explain it and never hide it.

## D-2 Foldables through `setDeviceMetricsOverride` parameters

`displayFeature` + `devicePosture` inside `setDeviceMetricsOverride` produced `device-posture` and `viewport-segments` media-query results and `env(viewport-segment-*)` geometry in the PoC. The dedicated `setDevicePostureOverride` worked for posture but `setDisplayFeaturesOverride` produced no observable segments in the tested Chromium. So the dedicated commands are a best-effort fallback only, and capability is detected by actually attempting the call (`SessionRecord.capabilities`).

## D-3 Posture mapping is honest about browser limits

Chrome only distinguishes `continuous` and `folded`. Half-folded = posture `folded` + fold line at the hinge. Not simulated: hinge angle, tabletop/tent distinctions, crease, OEM UI. The diagram is explicitly labelled "Diagram only".

## D-4 No content scripts, no host permissions

The audit is an `Runtime.evaluate` of serialised functions over the existing debugger session. This avoids `<all_urls>`, keeps the permission set to `debugger/sidePanel/storage/tabs`, and leaves no persistent code in pages. Trade-off: audit functions must be self-contained and are verified via the built bundle in e2e.

## D-5 Session registry in `chrome.storage.session`

MV3 service workers sleep. State is persisted after each change and rehydrated; ownership of the debugger is verified by probing (`getTargets().attached` is true for any client incl. DevTools). A hydration race (startup vs first message) was found by the e2e SW-suspension test and fixed with a shared promise.

## D-6 Per-tab queue with coalescing

Rapid device switching must never interleave commands or leave an intermediate state. Updates replace a per-tab "desired config"; only the newest queued task applies.

## D-7 Audit measures against the simulated viewport

Observed: with `mobile: true`, content wider than the viewport makes Chrome expand the layout viewport (`innerWidth` grows) while `documentElement.clientWidth` stays simulated. Using either as the reference yields false negatives/positives, so the simulated size is passed in. Elements that merely fill the expanded layout are treated as symptoms, not causes.

## D-8 Device data is labelled, never silently "verified"

`verified` means physical resolution + diagonal of both displays matched a fetched page (`verifiedSource`, enforced by validation and a unit test); CSS viewport = physical/DPR with a typical density bucket is derived for every profile. 16 profiles verified on 2026-12-02, the rest `estimated`. Custom devices are always `unverified`.

## D-9 Prefs/validation are defensive

All stored/received data is parsed with strict validators (`sanitizePreferences`, `parseRequest`, `validateDeviceProfile` never throws). Unknown message keys are rejected.

## D-10 Test strategy

Unit (pure logic) + integration (manager/handler against a simulated chrome.debugger that enforces attach rules) + e2e (real Chromium, real `chrome.debugger`, built extension) + compat (real websites, reported separately). Playwright uses `channel: 'chromium'` because branded Chrome 137+ ignores `--load-extension`.

## D-11 `tabs` permission instead of `activeTab`

The panel must follow tab switches and read URL/title without a fresh user gesture; `activeTab` only grants temporary access after a gesture.

## D-12 Plain Vite build, hand-written manifest

No CRX plugin: `public/manifest.json` is copied verbatim; the worker is an ES module entry named `background.js`. Fewer dependencies, fully inspectable output.

## D-13 Centering is a Chrome limitation; ship measured Fit + opt-in window fitting (0.2.0)

`setDeviceMetricsOverride` anchors the view at the top-left of the tab; `positionX/Y` only set `screenX/Y`, `viewport` pans inside the page, and DevTools uses a privileged `SetInspectedPageBounds`. Verified experimentally in real Chrome (docs/CENTERING.md). **Decision:** do not inject margins/transforms or build a screenshot/iframe viewer. Provide an accurate Fit, zoom modes and an opt-in "Fit window to device", and report Chrome's minimum window width honestly.

## D-14 Measure the browser area from the side panel, never from the emulated page

Under emulation `innerWidth/innerHeight` are the emulated values, so a host measurement taken once goes stale and re-measuring the page creates feedback loops. The side panel reports its own size (never emulated) plus the window size; the tab area = `window − panel − kW` / `panel + kH`, with the constants calibrated once from the un-emulated tab **after** the debugging bar has settled (the bar shrinks the tab, not the panel). An implausible calibration (panel opened as a tab) is rejected and Fit falls back to the probed size.

## D-15 Separate physical and CSS verification

A documented physical resolution says nothing about the CSS viewport (OS display-size setting). Statuses: `verified`, `physical-verified`, `css-verified`, `estimated`, `unverified`; sources are stored per kind and enforced by validation/tests. Chrome DevTools device presets are used as the CSS source where they exist.

## D-16 UA reload hint is class-based

`needsReloadForUa` = (emulated UA class ≠ UA class the page was loaded with). A document load under the current override (`tabs.onUpdated status=loading`) records the class, so reloads/navigations clear it, device switches never re-trigger it, and toggling back to the loaded class removes it. Auto-reload is an explicit opt-in (default off).

## D-17 Tri-fold devices are listed with partial emulation

Chrome's `setDeviceMetricsOverride` takes one `displayFeature`; the tri-fold's two folds cannot both be represented. They are included, flagged `emulation: 'partial'` with a note, and offer only unfolded/folded.

## D-18 Registry as compact data + generated inventory

`data.ts` holds terse rows; `profiles.ts` builds full profiles; `scripts/inventory.mjs` generates docs/DEVICE_INVENTORY.md so docs cannot drift from data.

## D-19 Screenshots: capture once at native resolution, resample locally

Changing the simulated viewport or DPR to export at another size would alter the page under test (media queries, `srcset`, layout) and race with the user. The worker captures the viewport at its real native pixels (`Page.captureScreenshot`, clip scale 1) and the panel resamples with canvas (halving steps for large downscales, high-quality smoothing, aspect ratio always preserved). 1× = CSS size, 2× = 2 × CSS size, Native = captured size, Custom = width or scale. Outputs larger than the capture are labelled Upscaled. Same-size PNG exports are the capture itself (no re-encode).

## D-20 Alternate fold states are temporary, locked and always restored

Folded/unfolded/both captures go through `SessionManager.withTemporaryStates`, which holds the tab lock, applies each state, waits for layout to settle, restores the scroll position, and restores the original configuration in `finally`. A per-tab capture lock in the handler refuses overlapping captures (`busy`). Full-page capture is only offered as a document-height capture with a lazy-load scroll pass and a 16,384 device-px cap that is surfaced to the user as "truncated" (reliable on tested sites; inner-scroller pages capture only the document).

## D-21 The gallery lives only in panel memory

Screenshots are never persisted or uploaded: they are blobs with object URLs, bounded to 12 items / 192 MB, revoked on removal. Persisting images in `storage` would need `unlimitedStorage` and keeps page content longer than the user expects.

## D-22 Window fitting is opt-in; fullscreen is never exited

0.2.0 enabled auto-fit by default, which resized the user's window unexpectedly. Since 0.3.0 the window is only touched when the user enables "Fit window automatically" or presses "Fit window now" (Advanced emulation). Fullscreen/maximized windows are skipped silently by the opt-in auto mode (no repeated warning); the manual button explains once why it cannot resize. Stored `autoFitWindow` values from before version 2 preferences are ignored (the old `true` was a default, not a choice).

## D-23 Availability and release evidence are separate from spec verification

`verification` says how trustworthy the numbers are; `availability` says whether the product is real (`released`) or a generic experiment (`conceptual`); `releaseEvidence` says whether the release is confirmed by the manufacturer or only by third-party reports. The UI shows these separately in the picker filters and the Data quality list. Conceptual profiles use the neutral manufacturer "Generic" and the Chrome DevTools Protocol docs as their only source.

## D-24 Pixel difference only for like-for-like captures

A difference between images of different sizes/densities is meaningless. `comparability()` requires equal full-page flag, CSS size, DPR and native size (±1 px); otherwise the difference view is disabled with the reason. The result is called a "visual difference", never a defect.
