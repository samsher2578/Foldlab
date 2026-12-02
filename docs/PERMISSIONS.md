# Permissions: why each is required

Manifest permissions: `debugger`, `sidePanel`, `storage`, `tabs`. There are **no host permissions** and **no content scripts**.

| Permission  | Why it is necessary                                                                                                                                                                                                                                                                                                                                                                     | What happens without it                                                          |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `debugger`  | The only supported way for an extension to run Chrome DevTools Protocol commands (`Emulation.setDeviceMetricsOverride`, touch/UA emulation, `Page.captureScreenshot`, `Runtime.evaluate` for the audit) on a **real, top-level tab**. This is the core architecture (no iframes, no proxy). Chrome shows its standard debugging banner while attached; Foldlab does not try to hide it. | No emulation, screenshots or audits.                                             |
| `sidePanel` | The primary UI is Chrome's side panel (`chrome.sidePanel`), so controls sit beside the page without covering it.                                                                                                                                                                                                                                                                        | No panel.                                                                        |
| `storage`   | Persists preferences (`storage.local`) and the per-tab session registry that lets the service worker recover after suspension (`storage.session`).                                                                                                                                                                                                                                      | Settings would be lost; sessions could not be recovered after the worker sleeps. |
| `tabs`      | Reads the URL/title of the active tab (to show the current site, detect restricted pages, validate navigation), listens for tab switch/close events and reloads/navigates the simulated tab. `activeTab` is not sufficient because the panel must follow tab switches without a new user gesture.                                                                                       | The panel could not tell which tab is active or whether it can be debugged.      |

## Deliberately not requested

- `<all_urls>` / host permissions: the audit runs through the debugger (`Runtime.evaluate`) on the tab you simulate, so no content script or host access is needed.
- `downloads`: reports and screenshots are saved with a normal `<a download>` link from the panel.
- `webRequest`/`declarativeNetRequest`: Foldlab never modifies headers, CSP or X-Frame-Options.
- `scripting`, `cookies`, `history`, `bookmarks`, `identity`, `notifications`: not needed.

## 0.2.0 note

No permission was added. Reading and resizing the browser window (`chrome.windows.getCurrent/get/update`, used for Fit and the opt-in "Fit window to device") needs no manifest permission. Resizing only happens on an explicit click and the original bounds are restored on Stop.
