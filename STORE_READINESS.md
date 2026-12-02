# Chrome Web Store readiness: Foldlab 0.3.0

Assessment date: 2026-12-02. **Nothing has been submitted or published.** Submission needs your explicit go-ahead, your developer account, a hosted privacy policy URL and a support contact.

## Verdict

**Technically ready for a first submission; not yet submitted, and approval cannot be guaranteed.** The extension builds, passes its automated gates and meets the packaging rules. Remaining items are publisher-side (below). The `debugger` permission is a sensitive permission that gets extra review attention; the single purpose and the justification below are written for that.

## Single purpose

> Testing websites on foldable and dual-screen devices through browser-level device emulation and related layout diagnostics.

Everything in the extension serves that purpose: device emulation (viewport, pixel ratio, touch, user agent, fold posture), layout diagnostics (audit), and exporting/comparing screenshots of the emulated page.

## Permissions and justifications (paste into the Privacy practices tab)

| Permission  | Justification                                                                                                                                                                                                                                                                                                                                                         |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `debugger`  | Required to apply device-metrics, touch and user-agent emulation and to capture screenshots and run the layout audit on the real tab the user chooses (Chrome DevTools Protocol). It is attached only after the user presses Start, only to that tab, and detached on Stop, tab close or Chrome's Cancel. Chrome's debugging notice is never hidden by the extension. |
| `sidePanel` | The control panel is Chrome's side panel so the controls sit beside the page being tested.                                                                                                                                                                                                                                                                            |
| `storage`   | Saves the user's preferences (favorite devices, custom devices, export settings, theme) locally, and the short-lived per-tab session state needed to recover after the service worker is suspended.                                                                                                                                                                   |
| `tabs`      | Reads the active tab's URL/title to show the site being tested, to refuse restricted pages (chrome://, Web Store) and to follow tab switches and closes.                                                                                                                                                                                                              |

No host permissions, no content scripts, no remotely hosted code. Details: [PERMISSIONS.md](PERMISSIONS.md).

## Policy checklist

| Area                   | Status                                                                                                                                                                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Remote code            | None: all code is in the package; MV3 default CSP; no `eval`/`new Function`. Declare "No, I am not using remote code".                                                                                                                                              |
| Data collection        | None. No analytics, telemetry, ads, accounts or network requests. Declare no data categories collected; certify the Limited Use statements. Screenshots/audit results stay in memory and are saved only by user click.                                              |
| Privacy policy         | [PRIVACY_POLICY.md](PRIVACY_POLICY.md) is written; it **must be hosted at a public URL** and linked in the dashboard (e.g. a GitHub Pages page or a repository file URL).                                                                                           |
| Deceptive/accuracy     | Descriptions and UI say "simulated"; no claim of hardware accuracy, universal compatibility or that results equal a real device. Estimated device data is labelled.                                                                                                 |
| Security circumvention | None: no iframe embedding, proxying, CSP/X-Frame-Options removal or bot-detection bypass; Chrome's debugging notice stays visible.                                                                                                                                  |
| Branding/trademarks    | Device names are used descriptively (nominative use). Do not use manufacturer logos. The store screenshots show no third-party sites or logos.                                                                                                                      |
| Third-party licenses   | React, React DOM and Scheduler (MIT) are bundled; notices ship in `THIRD_PARTY_NOTICES.txt`. See [LICENSE_AUDIT.md](LICENSE_AUDIT.md). The project itself has no licence file yet: **choose one before publishing the source** (not required for store submission). |

## Listing draft

- **Name** (<=75 chars): `Foldlab: Foldable & Dual-Screen Device Tester` (45 chars)
- **Short description** (<=132 chars, 130): `Test websites on foldable and dual-screen device sizes in a real Chrome tab: fold states, layout audit and screenshots. All local.`
- **Category:** Developer Tools. **Language:** English.

**Detailed description**

> Foldlab shows how your website behaves on foldable and dual-screen phones, in the real Chrome tab you are already using. It applies browser-level device emulation (viewport size, pixel ratio, touch, user agent and fold posture) through Chrome's debugger API, so your page stays a normal top-level page: sign-in sessions, localhost, staging sites and pages that forbid iframes all work.
>
> What you can do
>
> - Pick from a library of foldable and dual-screen profiles (released devices, your own custom devices and clearly labelled conceptual profiles) with source references and a verification status for each.
> - Switch unfolded, half-folded and folded states, rotate, and zoom the view without changing the page's CSS viewport.
> - Run a layout audit: horizontal overflow, content under the hinge, small touch targets and more, with selectors you can copy and an on-page highlight.
> - Export screenshots at 1x, 2x, native or custom size in PNG, JPEG or WebP; capture folded and unfolded together or the full page; compare before and after.
>
> Privacy: everything runs on your computer. No accounts, no analytics, no uploads. While simulating, Chrome shows its standard "started debugging this browser" notice; Foldlab never hides it.
>
> Foldlab simulates viewport, pixel ratio, touch, user agent and fold posture. It does not reproduce real hardware, hinge angles or other browser engines, and device data marked "estimated" is approximate.

**Feature highlights:** real top-level tab (no iframes or proxies) · fold states and rotation · device library with data-quality labels · layout audit with copy-selector and highlights · screenshot export with exact size control, ZIP, comparison · local only, no tracking.

## Assets

| Asset                    | Requirement (Chrome Web Store, checked 2026-12-02: re-check at submission) | Status                                                                                                                                                                                                                                                                                                             |
| ------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Store icon 128x128       | 128x128 PNG, ~16 px transparent padding around ~96 px artwork              | **Done** (`public/icons/icon-128.png`, generated by `scripts/make-icons.mjs`)                                                                                                                                                                                                                                      |
| Screenshots              | 1-5, 1280x800 (or 640x400), PNG/JPEG without alpha                         | **Done (drafts)**: `docs/store/store-1-fold-states.png`, `store-2-layout-audit.png`, `store-3-screenshots.png`, built from real extension output of local fixtures (no third-party sites) by `tests/visual/store-shots.mjs`. They are composed layouts of real panel and capture images, not mock-ups of features. |
| Small promo tile 440x280 | Optional but recommended                                                   | Not made                                                                                                                                                                                                                                                                                                           |
| Marquee 1400x560         | Optional                                                                   | Not made                                                                                                                                                                                                                                                                                                           |
| Support / homepage URL   | Required in the dashboard                                                  | **Missing**: needs the publisher's URL                                                                                                                                                                                                                                                                             |

## Remaining blockers (publisher-side)

1. Host the privacy policy at a public URL and enter it in the dashboard.
2. Provide a support contact / homepage URL (the privacy policy also needs a contact).
3. Choose and add a project licence if the source will be public.
4. Run the manual checks in TESTING_REGISTER.md "Manual verification required" in branded Chrome (side panel from the toolbar icon, shortcuts, Cancel on the debugging bar, real touch at scaled zoom).
5. Pay the one-time developer registration fee and complete account verification if not already done.
6. Re-check the dashboard's asset and policy requirements on the day of submission.

## Quality evidence

See [TESTING_REGISTER.md](TESTING_REGISTER.md) (automated gates, real-site compatibility, manual items) and [docs/SECURITY_REVIEW.md](docs/SECURITY_REVIEW.md).
