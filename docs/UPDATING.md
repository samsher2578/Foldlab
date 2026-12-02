# Updating to 0.3.0 (from 0.1.x or 0.2.x) without losing your settings

Foldlab keeps favorites, recent devices, custom devices, theme and toggles in `chrome.storage.local`, which Chrome ties to the **extension ID**. Keep the same ID and everything is preserved; 0.3.0 migrates the old format automatically (`fitToTab` becomes the new viewing mode, custom devices stay valid).

## If you loaded the unpacked `dist/` folder (developer mode)

1. Build or unzip the new version **into the same folder path** you loaded before (replace the files in that `dist/` folder, or point your build to it): `npm run build` in the project updates `dist/` in place.
2. Open `chrome://extensions` and press the **reload** (circular arrow) button on the Foldlab card. The extension ID does not change, so settings stay.
3. Close and reopen the side panel.

> Do **not** remove the extension and load it again from a different folder: Chrome assigns a new ID to an unpacked extension loaded from a new path and the old storage is not carried over.

## If you installed from a zip you unpacked elsewhere

Extract `foldlab-0.3.0.zip` over the old folder (same path), then use the reload button as above.

## Chrome Web Store installs (future)

Chrome updates the extension in place; storage is kept.

## How to tell the update worked

Open `chrome://extensions`: Foldlab must show **Version 0.3.0**, and the panel must show a **Help** section and a Screenshots section with an **Export size** selector. If you still see the old controls, Chrome is running the old files: rebuild/replace the folder contents and press the reload button on the extension card.

## What changes

- Active simulations stop when the extension reloads (Chrome detaches debuggers). Press Start again.
- First run after updating shows the debugger note once; dismissing it persists.
- Your last-used device is selected; the viewing mode becomes Fit (or 100% if you had "Fit to tab" turned off).

## Updating this installation in place (the folder Chrome already uses)

```bash
rsync -a --delete "/Users/Apple/Documents/extension/dist/" "/Users/Apple/Downloads/foldlab-0.1.0/"
```

Then press the reload button on the Foldlab card in `chrome://extensions`. The folder name does not matter to Chrome; its **path** is what ties the extension ID (and your saved settings) to the install, so keep using the same folder.

## What changes in 0.3.0

- The browser window is no longer auto-fitted: "Fit window automatically" is now **off** and lives in Advanced emulation → Browser window. Turn it on there if you want it.
- Screenshots have an export size/format selector (1× by default, i.e. CSS viewport size; use Native for the old behaviour).
- A short introduction appears once; it can be reopened from Help.
