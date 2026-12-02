# Updating from 0.1.x to 0.2.0 without losing your settings

Foldlab keeps favorites, recent devices, custom devices, theme and toggles in `chrome.storage.local`, which Chrome ties to the **extension ID**. Keep the same ID and everything is preserved; 0.2.0 migrates the old format automatically (`fitToTab` becomes the new viewing mode, custom devices stay valid).

## If you loaded the unpacked `dist/` folder (developer mode)

1. Build or unzip 0.2.0 **into the same folder path** you loaded before (replace the files in that `dist/` folder, or point your build to it): `npm run build` in the project updates `dist/` in place.
2. Open `chrome://extensions` and press the **reload** (circular arrow) button on the Foldlab card. The extension ID does not change, so settings stay.
3. Close and reopen the side panel.

> Do **not** remove the extension and load it again from a different folder: Chrome assigns a new ID to an unpacked extension loaded from a new path and the old storage is not carried over.

## If you installed from a zip you unpacked elsewhere

Extract `foldlab-0.2.0.zip` over the old folder (same path), then use the reload button as above.

## Chrome Web Store installs (future)

Chrome updates the extension in place; storage is kept.

## What changes

- Active simulations stop when the extension reloads (Chrome detaches debuggers). Press Start again.
- First run after updating shows the debugger note once; dismissing it persists.
- Your last-used device is selected; the viewing mode becomes Fit (or 100% if you had "Fit to tab" turned off).
