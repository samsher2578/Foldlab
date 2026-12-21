# Foldlab

Test your website on foldable phones, dual-screen devices, phones and tablets **in a real Chrome tab**.

**Version 0.16.1** · Chrome 120+ · Manifest V3 · Runs entirely on your computer

![Foldlab side panel next to a page simulated unfolded and folded](docs/store/store-1-fold-states.png)

## Contents

- [What it does](#what-it-does)
- [Features](#features)
- [Installation](#installation)
- [Quick start](#quick-start)
- [Using Foldlab](#using-foldlab)
- [Fold states](#fold-states)
- [Layout audit](#layout-audit)
- [Screenshots](#screenshots)
- [Privacy and permissions](#privacy-and-permissions)
- [Troubleshooting](#troubleshooting)
- [Limitations](#limitations)
- [Development](#development)
- [Documentation](#documentation)

## What it does

Foldlab uses Chrome's debugger API and the Chrome DevTools Protocol (CDP) to emulate a device on the tab you are already looking at.

```
Side panel (React)  ->  Service worker  ->  chrome.debugger  ->  CDP  ->  your real Chrome tab
```

Your site stays a normal top-level page, so cookies, sign-in sessions, `localhost`, staging sites and pages that forbid iframes (`X-Frame-Options`, CSP `frame-ancestors`) all work. Foldlab never embeds, proxies or rewrites your site.

It is a **simulation, not real hardware**. Pages are always rendered by Chrome, including on iPhone and iPad profiles.

## Features

| Feature         | What you get                                                                                |
| --------------- | ------------------------------------------------------------------------------------------- |
| Device library  | 209 built-in profiles (206 real products, 3 generic), plus your own custom devices          |
| Breakpoint tags | One tap to switch between **Mobile**, **Fold** and **Tab** screens                          |
| Fold states     | Unfolded, half-folded and folded, in portrait or landscape                                  |
| Zoom            | Fit, 100%, 75%, 50% or custom                                                               |
| Layout audit    | Finds likely layout problems, including content under a hinge                               |
| Screenshots     | Viewport, full page or fold states; PNG, JPEG or WebP; gallery, ZIP download and comparison |
| Guide           | A plain-language explanation of every control, at the bottom of the panel                   |

## Installation

You need [Node.js](https://nodejs.org) and Chrome 120 or newer.

1. Get the code:

```bash
git clone https://github.com/samsher2578/Foldlab.git
```

2. Install the libraries and build the extension:

```bash
cd Foldlab && npm install && npm run build
```

3. Open `chrome://extensions` and turn on **Developer mode**.
4. Click **Load unpacked** and choose the `dist/` folder.
5. Pin Foldlab, then click its icon to open the side panel.

To update later, pull the new code, run `npm run build` again and click reload on Foldlab in `chrome://extensions`. See [docs/UPDATING.md](docs/UPDATING.md) to keep your settings.

`npm run package` writes `release/foldlab-<version>.zip`, the format the Chrome Web Store expects. Foldlab has not been published there.

## Quick start

1. **Open a website** in a normal Chrome tab.
2. **Pick a screen**: tap a breakpoint tag or open the device list.
3. **Press Start.** The page now behaves as if it is on that screen.
4. **Press Stop.** The tab goes back to normal.

Chrome shows a "started debugging this browser" bar while Foldlab is running. This is required by Chrome's debugger API.

## Using Foldlab

### Choosing a device

- **Breakpoint tags** switch to a device of that screen type (your most recent one, or a default) and limit the device list to it.
- **The device list** shows only the devices under the selected tag (Mobile, Fold or Tab). Search it (`Fold7`, `Z Flip 7`, `Duo`, `pixel pro fold`), star favorites, and under Fold narrow it to book-style, flip-style, dual-screen or tri-fold.
- **Custom devices** let you save any screen size and pixel ratio.

### Controls

| Control                         | What it does                                                            |
| ------------------------------- | ----------------------------------------------------------------------- |
| Unfolded / Half-folded / Folded | Switches between the open and closed screen (foldable devices only)     |
| Portrait / Landscape            | Turns the device                                                        |
| Fit, 100%, 75%, 50%, Custom     | Changes visual zoom only; the page still sees the full screen size      |
| Reset                           | Restores the device's default settings                                  |
| Advanced emulation              | Touch, user agent, custom width, height and pixel ratio, browser window |

Changing device, fold state or orientation does not reload the page. If the new device needs a different user agent, a **Reload** hint appears.

### Keyboard shortcuts

Change them at `chrome://extensions/shortcuts`.

| Default     | Action                                                            |
| ----------- | ----------------------------------------------------------------- |
| Alt+Shift+F | Start / stop simulation on the active tab (uses your last device) |
| Alt+Shift+G | Cycle unfolded / half-folded / folded                             |
| Alt+Shift+R | Rotate                                                            |

### Why the page is not centered

Chrome places the simulated screen at the top-left of the tab and gives extensions no way to move it. **Fit** scales it to the space available. If you want the window shaped around the page, turn on **Advanced emulation → Browser window** (off by default; your window is restored on Stop). Details: [docs/CENTERING.md](docs/CENTERING.md).

## Fold states

Chrome only knows two postures, `continuous` and `folded`. Foldlab maps device states to them like this:

| State                                    | Display                  | Browser posture | Viewport segments                                      |
| ---------------------------------------- | ------------------------ | --------------- | ------------------------------------------------------ |
| Unfolded (continuous panel)              | main                     | `continuous`    | 1                                                      |
| Unfolded (dual-screen, e.g. Surface Duo) | main (both screens)      | `continuous`    | 2, with the real hinge gap                             |
| Half-folded                              | main                     | `folded`        | 2, split at the fold line (no gap for flexible panels) |
| Folded / closed                          | cover (or single screen) | `continuous`    | 1                                                      |

Posture and viewport-segment emulation depend on your Chrome version. Foldlab detects what is supported and disables the rest. The device diagram in the panel is a schematic; your site is shown in the real tab.

## Layout audit

![Layout audit findings next to a simulated dual-screen page](docs/store/store-2-layout-audit.png)

The audit checks for horizontal overflow, elements outside the screen, fixed minimum widths, clipped text, small touch targets (WCAG 2.2, 24 px), large fixed bars, content under a hinge or fold line, differences between folded and unfolded, and optional Webflow checks.

- Findings are marked **measured** (a fact about the page) or **heuristic** (check it yourself).
- You can highlight an element on the page or copy its CSS selector.
- Reports download as Markdown or JSON.
- Your site's source is never modified.

The audit measures against the simulated screen width. On pages that overflow, `window.innerWidth` can be larger than that, so the report shows both.

## Screenshots

![Screenshot export options and side-by-side comparison](docs/store/store-3-screenshots.png)

| Option      | Choices                                                                   |
| ----------- | ------------------------------------------------------------------------- |
| Capture     | Current screen, full page, folded, unfolded, or both folded and unfolded  |
| Export size | 1× (default), 2×, native pixel ratio, or a custom width or scale          |
| Format      | PNG, JPEG or WebP                                                         |
| Compare     | Side by side, slider, overlay, or pixel difference for equal-sized images |

Images larger than the captured pixels are marked **Upscaled**. Screenshots are kept only while the panel is open (up to 12 images or 192 MB), so download the ones you want to keep.

## Privacy and permissions

No backend, no analytics, no remote code. Nothing is uploaded. See [PRIVACY_POLICY.md](PRIVACY_POLICY.md).

| Permission  | Why it is needed                                     |
| ----------- | ---------------------------------------------------- |
| `debugger`  | Simulates the device, takes screenshots, runs audits |
| `sidePanel` | Shows the controls beside the page                   |
| `storage`   | Saves your settings and running sessions             |
| `tabs`      | Knows which tab is active and reloads it when asked  |

There are no host permissions and no content scripts. Full reasoning: [PERMISSIONS.md](PERMISSIONS.md).

## Troubleshooting

| Problem                                | What to do                                                                                                         |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Start is disabled                      | Chrome's own pages, the Web Store, extension pages and `file://` cannot be tested. Open an `http` or `https` page. |
| "Another debugger is already attached" | Close the other extension or debugging tool using the tab, then press Start again.                                 |
| The mobile site does not appear        | Reload the page once after pressing Start.                                                                         |
| Fold or posture CSS does not react     | Make sure the tab is visible. Half-folded is disabled if your Chrome does not support it.                          |
| The page looks smaller than expected   | You are on **Fit**. Choose **100%** for actual size.                                                               |
| Empty space beside the page            | Chrome fills the unused part of the tab. It is not part of your site.                                              |
| Odd results with DevTools open         | DevTools device mode and Foldlab share settings. Use one at a time.                                                |

### Hiding Chrome's debugging bar

An extension cannot hide this bar. You can close it with **×** (debugging continues; select **Fit** again). To keep it hidden, double-click `scripts/open-chrome-without-debug-bar.command` on macOS. It asks first, then reopens Chrome with `--silent-debugger-extension-api`. This hides the notice for **every** extension that uses the debugger, so use it only if you trust all of them.

## Limitations

- Hinge angle, tent and tabletop modes, the screen crease and manufacturer interfaces are not simulated.
- Tri-fold devices are only partly supported.
- 163 of the 209 profiles use estimated values. Sources are listed in [docs/DEVICE_INVENTORY.md](docs/DEVICE_INVENTORY.md).
- Very long pages are cut off in full-page screenshots.

Full list: [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## Development

| Command                                 | Purpose                                                             |
| --------------------------------------- | ------------------------------------------------------------------- |
| `npm run dev`                           | Rebuild `dist/` on change (then reload the extension)               |
| `npm run build`                         | Typecheck and production build into `dist/`                         |
| `npm run package`                       | Build and write `release/foldlab-<version>.zip`                     |
| `npm test`                              | Unit and integration tests (Vitest, simulated CDP)                  |
| `npm run test:e2e`                      | Build, then Playwright tests against the extension in real Chromium |
| `npm run lint` / `npm run format:check` | ESLint / Prettier                                                   |
| `npm run test:all`                      | Typecheck, lint, unit, integration and end-to-end tests             |
| `node tests/compat/run.mjs`             | Compatibility run on real websites (needs network)                  |

Before the first end-to-end run, install Playwright's Chromium once (branded Chrome 137+ no longer loads unpacked extensions from the command line):

```bash
npx playwright install chromium
```

### Project layout

| Folder            | Contents                                |
| ----------------- | --------------------------------------- |
| `src/sidepanel`   | The panel interface                     |
| `src/components`  | Interface building blocks               |
| `src/background`  | Service worker and message validation   |
| `src/emulation`   | Device emulation and session handling   |
| `src/devices`     | Device data, search and validation      |
| `src/audit`       | Layout audit                            |
| `src/screenshots` | Capture, export, gallery and comparison |
| `tests`           | Unit, integration and end-to-end tests  |

## Documentation

| File                                               | About                              |
| -------------------------------------------------- | ---------------------------------- |
| [CHANGELOG.md](CHANGELOG.md)                       | What changed in each version       |
| [CLAUDE.md](CLAUDE.md)                             | Architecture and development rules |
| [DECISIONS.md](DECISIONS.md)                       | Why things are built this way      |
| [TESTING_REGISTER.md](TESTING_REGISTER.md)         | Test results                       |
| [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md)     | Website compatibility results      |
| [docs/DEVICE_DATA.md](docs/DEVICE_DATA.md)         | How device data is recorded        |
| [docs/SECURITY_REVIEW.md](docs/SECURITY_REVIEW.md) | Security review                    |
| [STORE_READINESS.md](STORE_READINESS.md)           | Chrome Web Store status            |
| [LICENSE_AUDIT.md](LICENSE_AUDIT.md)               | Third-party licences               |
