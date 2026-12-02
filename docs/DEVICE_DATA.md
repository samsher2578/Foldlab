# Device data

Profiles live in `src/devices/data.ts` (compact rows) → `profiles.ts` (builder) with the model in `types.ts`, validation in `validate.ts` and search/grouping in `search.ts`. The full table with per-device sources is generated: **[DEVICE_INVENTORY.md](DEVICE_INVENTORY.md)** (`node scripts/inventory.mjs`).

## Terminology (kept strictly separate)

- **Physical resolution**: pixels of the panel.
- **CSS viewport**: what the website sees. Derived as `round(physical / DPR)` unless a source states it.
- **DPR**: Android density bucket for the model (420 dpi = 2.625, 480 dpi = 3, …).
- **Continuous** display: one flexible panel, fold crease only, gap 0. **Dual-screen**: two panels with a physical hinge gap; spanned CSS size includes the gap (validated: `(css.width − gap) × dpr ≈ physical.width`).
- **Tri-fold**: three panels, two hinges; emulation is **partial** (one display feature max).

## Verification status

| Status              | Meaning                                                                               | Count                                  |
| ------------------- | ------------------------------------------------------------------------------------- | -------------------------------------- |
| `verified`          | Physical resolution/diagonal AND CSS viewport/DPR both come from named, dated sources | 3 (Galaxy Z Fold5, Fold6, Surface Duo) |
| `physical-verified` | Physical resolution/diagonal matched a fetched page; **CSS viewport/DPR are derived** | 33 (incl. Apple iPhone Duo)            |
| `css-verified`      | CSS viewport/DPR from a named source (Chrome DevTools preset); physical not confirmed | 1 (Pixel 9 Pro Fold)                   |
| `estimated`         | Recalled, single third-party source, or snippet-only                                  | 42                                     |
| `unverified`        | User-defined custom devices                                                           | n/a                                    |

A documented physical resolution **never** upgrades the CSS viewport to verified (enforced by a unit test).

## Sources used (read 2026-12-02)

- **Chrome DevTools device presets** (`ChromeDevTools/devtools-frontend`, `EmulatedDevices.ts`, file last changed 2026-10-30): CSS viewports/DPR/hinge for Galaxy Z Fold 5 (344×882 cover, 690×829 main, fold at x=345), Galaxy Z Fold 6 (412×968, 744×860), Pixel 9 Pro Fold (412×922, 836×842) and Surface Duo (540×720 single, 1114×720 spanned, 34 px hinge, DPR 2.5). The Fold6 / Pixel 9 Pro Fold presets are not simply physical ÷ 2.625; Foldlab follows Chrome's numbers.
- **Wikipedia** device articles (Samsung, Pixel, Xiaomi MIX Fold 2/3, Huawei Mate X/X2/X3, Surface Duo): physical resolution/diagonal.
- **Manufacturer pages** that returned values: OPPO Find N3/N5/N6/N2 Flip/N3 Flip specs, OnePlus Open specs, Huawei Mate X6/X7/Xs 2/XT specs.
- Third-party aggregators (Beebom, Notebookcheck, 9to5Google, Ubergizmo) for Motorola, newer Xiaomi, Honor and Huawei flips: **single-source → `estimated`**.
- GSMArena was unreachable (HTTP 402 via its paywall redirect) and most manufacturer spec pages returned no values or blocked automation.

## Corrections made in 0.2.0

Huawei Mate X2 cover 1160×2700 (was 1080×2480); Xiaomi MIX Flip inner 1224×2912 / cover 1392×1208 (was 1080×2520 / 1080×1200); Surface Duo 2 spanned 1110×757 CSS; Galaxy Z Fold Special Edition is a **2024 Korea-only** model (no 2021 model exists in the sources).

## Release-date notes

Release months come from Wikipedia/Honor/Huawei/Samsung pages; a few are marked uncertain in the per-device notes (Razr 50 / 60, Magic V6 China vs global, Mate Xs 2, Flip7 FE).

## Upgrading a profile

Add the page that states the values: set `st`, `ph` (physical source) and/or `css`/`cssv` in `src/devices/data.ts`, run `node scripts/inventory.mjs` and the unit tests (they require a dated https source for any verified status).
