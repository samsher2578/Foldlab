# Chrome Web Store readiness checklist

Status as of 2026-12-02. `[x]` = done and verified here, `[ ]` = still to do by the publisher.

## Package

- [x] `dist/manifest.json` is MV3, valid, loads in Chromium (e2e)
- [x] Icons 16/32/48/128 present
- [x] `npm run package` produces `release/foldlab-<version>.zip` with `manifest.json` at the root (archive integrity tested with `unzip -t`)
- [x] No remotely hosted code; CSP is the MV3 default (no `unsafe-eval`/inline script)
- [ ] Add `THIRD_PARTY_NOTICES.txt` (React / React DOM MIT notices) to `public/` (see LICENSE_AUDIT.md)
- [ ] Bump `version` in `package.json` **and** `public/manifest.json` for each submission

## Listing

- [ ] Store screenshots (1280x800 or 640x400): capture from branded Chrome with the side panel open
- [ ] Small promo tile 440x280 (optional marquee 1400x560)
- [ ] Short description (<=132 chars) and detailed description (use README "What it does")
- [ ] Category: Developer Tools; language: English
- [ ] Support contact and homepage URL

## Privacy / policy

- [x] PRIVACY_POLICY.md (local-only; host it at a public URL and link it in the dashboard)
- [ ] Complete the "Privacy practices" tab: single purpose = "Simulate foldable/dual-screen devices on the current tab for web testing"; justify `debugger`, `sidePanel`, `storage`, `tabs` (text in docs/PERMISSIONS.md); declare **no** data collection; certify limited-use compliance
- [ ] Be ready for the review note that `debugger` is a sensitive permission: it is core to the single purpose and Chrome's own banner stays visible

## Quality

- [x] Typecheck, lint, 107 unit/integration, 36 e2e pass (TESTING_REGISTER.md)
- [ ] Manual pass in branded Chrome: side-panel open, shortcuts, banner + Cancel button, tab-switching feel (TESTING_REGISTER.md "Manual verification required")
- [x] 78 profiles: 36 with at least one verified value, 42 `estimated` (docs/DEVICE_INVENTORY.md)
