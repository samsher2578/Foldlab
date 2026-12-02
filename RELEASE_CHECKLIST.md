# Release checklist

Use for every release. `[ ]` boxes are for the person releasing.

## 1. Version

- [ ] Same version in `package.json`, `package-lock.json` (two places) and `public/manifest.json`; no `version_name` unless intentional
- [ ] `CHANGELOG.md` entry; README "Version" line
- [ ] Zip name matches: `release/foldlab-<version>.zip`

## 2. Gates (all must pass; record real results in TESTING_REGISTER.md)

```bash
npm run typecheck && npm run lint && npx prettier --check . && npm test
npm run build && npx playwright test
npm audit
npm run package
```

- [ ] `unzip -t release/foldlab-<version>.zip` reports no errors
- [ ] `dist/manifest.json` has the new version, exactly the permissions `debugger`, `sidePanel`, `storage`, `tabs`, no `host_permissions`, no `content_scripts`
- [ ] `diff -r dist <(unzip into a temp dir)` shows the zip equals `dist/`
- [ ] `public/THIRD_PARTY_NOTICES.txt` present in `dist/`

## 3. Real-world run (needs network; separate from CI)

- [ ] `node tests/compat/run.mjs` (writes `docs/compat-results.json`); update docs/COMPATIBILITY.md; sites that block automation are recorded as LIMITED, never as PASS

## 4. Manual checks in branded Chrome (cannot be automated here)

- [ ] Load the unpacked `dist/` (or the zip contents), open the side panel from the toolbar icon
- [ ] Start/Stop on a real site; Chrome's debugging bar visible and its Cancel button detaches cleanly
- [ ] Keyboard shortcuts (Alt+Shift+F / G / R); real touch/mouse hit-testing at 75% and 50%
- [ ] Window not resized by default; fullscreen untouched; opt-in "Fit window" works and restores on Stop
- [ ] Screenshot: 1x/2x/native files have the previewed size; clipboard copy works; ZIP opens

## 5. Docs and privacy

- [ ] PERMISSIONS.md, PRIVACY_POLICY.md, KNOWN_LIMITATIONS.md, STORE_READINESS.md, LICENSE_AUDIT.md reflect this release
- [ ] No analytics, remote code or new permission slipped in (`git diff` of manifest and `src/` for `fetch`, `XMLHttpRequest`, `WebSocket`, `eval`)

## 6. Submit (only with explicit approval)

- [ ] Upload the zip, complete the listing and Privacy practices tabs from STORE_READINESS.md, submit for review
- [ ] After approval: tag the release and keep the zip with the TESTING_REGISTER entry
