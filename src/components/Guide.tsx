/** Plain-language user guide: what every part of the panel does. Keep it in step with the UI. */
const TOPICS: { title: string; points: [string, string][] }[] = [
  {
    title: 'Quick start',
    points: [
      ['1. Open a website', 'Use a normal Chrome tab and its own address bar.'],
      ['2. Pick a screen', 'Tap a tag or choose a device from the list.'],
      ['3. Press Start', 'The page in that tab now behaves like it is on that screen.'],
      ['4. Press Stop', 'The tab goes back to normal.'],
    ],
  },
  {
    title: 'Choosing a device',
    points: [
      [
        'Mobile / Fold / Tab',
        'Quick tags. Each one switches to a device of that kind and limits the device list to it.',
      ],
      [
        'Device list',
        'Shows only the devices under the chosen tag. Search it, narrow foldables by type, and star your favorites.',
      ],
      [
        'Unfolded / Half-folded / Folded',
        'Only for foldable devices: switches between the open and closed screen.',
      ],
      ['Portrait / Landscape', 'Turns the device. The round arrow button rotates it too.'],
      ['Reset', "Puts the device's default settings back."],
    ],
  },
  {
    title: 'Zoom',
    points: [
      ['Fit', 'Shrinks a large screen so it fits your window.'],
      ['100% / 75% / 50% / Custom', 'Fixed zoom levels. At 100% a tall screen may not fit in the window.'],
      ['Layout', 'No. The website still sees the same screen size.'],
      [
        'Empty space beside the page',
        'That is Chrome filling the unused part of the tab. It is not your website.',
      ],
    ],
  },
  {
    title: 'Advanced emulation',
    points: [
      [
        'Touch and User agent',
        'Make the site think it has a touchscreen, or that a phone or computer is visiting.',
      ],
      ['Width / Height / DPR', 'Test your own screen size. DPR means pixel density.'],
      ['Browser window', 'Optional: resizes your Chrome window to fit the simulated screen.'],
      ['Custom device', 'Save a screen that is not in the list.'],
    ],
  },
  {
    title: 'Layout audit',
    points: [
      ['Run audit', 'Checks the page for likely layout problems, such as content wider than the screen.'],
      ['Compare folded / unfolded', 'Shows which problems appear in only one of the two states.'],
      ['Highlight and Copy selector', 'Find the element on the page, or copy its CSS selector.'],
      ['Download report', 'Saves the results as a file. Check findings yourself: some can be false alarms.'],
    ],
  },
  {
    title: 'Screenshots',
    points: [
      ['Capture', 'What is on screen now, the full page, or the folded and unfolded states.'],
      ['Export size and Format', 'Choose how large the image is and save it as PNG, JPEG or WebP.'],
      ['After capturing', 'Preview, download, copy, download several as a ZIP, or compare two images.'],
      ['Keep your images', 'Download them: they are cleared when this panel is closed.'],
    ],
  },
  {
    title: 'Good to know',
    points: [
      [
        'The “debugging” bar',
        'Chrome always shows it while Foldlab is running. Cancel on that bar also stops it.',
      ],
      [
        'Pages that cannot be tested',
        'Chrome’s own pages, the Chrome Web Store, other extensions and local files.',
      ],
      [
        'How accurate is it?',
        'It is a simulation, not the real device. iPhone and iPad screens are still drawn by Chrome, not Safari.',
      ],
      ['Shortcuts', 'Alt+Shift+F start or stop · Alt+Shift+G change fold state · Alt+Shift+R rotate.'],
      ['Privacy', 'Everything runs on your computer. Nothing is uploaded.'],
    ],
  },
];

export function Guide({ version }: { version: string }) {
  return (
    <div className="guide" data-testid="guide">
      {TOPICS.map((t) => (
        <div key={t.title}>
          <strong className="small">{t.title}</strong>
          <ul className="small help-list">
            {t.points.map(([name, text]) => (
              <li key={name}>
                <strong>{name}:</strong> {text}
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="muted small" data-testid="guide-version">
        Foldlab version {version}
      </div>
    </div>
  );
}
