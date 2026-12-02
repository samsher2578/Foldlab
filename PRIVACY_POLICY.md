# Foldlab Privacy Policy

_Last updated: 2026-12-02 (version 0.3.0)_

Foldlab is a developer tool that runs **entirely on your computer**. It has no server, no account, no analytics and no advertising.

## What Foldlab does with your data

| Data                                                                                                                     | Used for                                                                                                                  | Where it lives                                                                                                                                    | Leaves your device? |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| URL and title of the tab you simulate                                                                                    | Showing the current website and applying emulation to the right tab                                                       | Memory and `chrome.storage.session` (cleared when the browser closes)                                                                             | **No**              |
| Your preferences (theme, favorite/recent devices, custom devices you create, toggles)                                    | Restoring your settings                                                                                                   | `chrome.storage.local` on your device                                                                                                             | **No**              |
| Browser window and side-panel size (to fit the page to the available area; used only in memory and never stored or sent) | Fit / viewing modes, optional "Fit window to device" (remembers the original window bounds in session storage until Stop) | Memory and `chrome.storage.session`                                                                                                               | **No**              |
| Layout audit results (element selectors, sizes, short text snippets)                                                     | Showing and downloading the report you request                                                                            | Side panel memory; a file only if you click download                                                                                              | **No**              |
| Screenshots and comparison images                                                                                        | Showing, comparing, copying and downloading what you request                                                              | Side panel memory only (cleared when you delete them or close the panel); a file only if you click download; the clipboard only if you click Copy | **No**              |
| Export settings (size, format, quality, capture mode) and whether you dismissed the introduction                         | Restoring your choices                                                                                                    | `chrome.storage.local` on your device                                                                                                             | **No**              |

Foldlab does **not** collect or transmit browsing history, page content, cookies, form data, passwords, credentials, or personal information. It does not read cookies or storage of the pages you test, and it does not change your sign-in state.

## No network communication

Foldlab makes no network requests of its own and contains no remotely hosted code. The pages you test load directly in your normal browser tab exactly as they would without Foldlab (with the device size and user-agent you selected). The only external links in the interface are the "Source" links of device profiles, which open in a new tab only when you click them.

## Browser debugging notice

Foldlab uses Chrome's debugger API to emulate a device on the tab you choose. While a simulation is running, Chrome shows a banner such as "Foldlab started debugging this browser". This banner is required by Chrome and is how you can tell debugging is active. Foldlab does not hide it. Stopping the simulation (or closing the tab, or pressing Chrome's Cancel button) removes all emulation and detaches the debugger.

## Audit highlights

When you ask for highlights, Foldlab temporarily adds a non-interactive outline overlay to the page you are testing. It is removed when you remove it, when you stop the simulation, or when the page is reloaded. Foldlab never changes the source files of your website.

## Your control

- Remove all stored preferences: uninstall the extension, or clear its site data in `chrome://extensions`.
- Reports and screenshots are only written to disk when you click a download button.

## Changes and contact

Changes to this policy will be recorded in `CHANGELOG.md`. Questions: open an issue in the project repository (add your support contact before store submission).
