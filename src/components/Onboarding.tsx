/** Lightweight first-run introduction (dismissible, reachable again from Help) and the Help section. */
export function Onboarding({ onDismiss }: { onDismiss: () => void }) {
  return (
    <section className="onboarding" aria-label="Quick introduction" data-testid="onboarding">
      <div className="row">
        <strong className="grow">Welcome to Foldlab</strong>
        <button type="button" className="btn sm" onClick={onDismiss} data-testid="onboarding-dismiss">
          Got it
        </button>
      </div>
      <ol className="small">
        <li>Open the site you want to test in a normal tab, then press Start.</li>
        <li>Pick a device, then switch between unfolded, half-folded and folded, or rotate it.</li>
        <li>Use Layout audit and Screenshots to review the result. Stop restores the tab.</li>
      </ol>
      <div className="muted small">
        Chrome shows a “started debugging this browser” bar while Foldlab runs. That is required and expected.
        Nothing is uploaded; everything stays on this computer.
      </div>
    </section>
  );
}

export function HelpSection({ onShowIntro }: { onShowIntro: () => void }) {
  return (
    <div className="stack" data-testid="help">
      <button type="button" className="btn sm" onClick={onShowIntro} data-testid="show-intro">
        Show the introduction again
      </button>
      <ul className="small help-list">
        <li>
          <strong>Why the debugging bar?</strong> Foldlab uses Chrome&apos;s debugger API on the one tab you
          start. Chrome always shows its notice while that is attached; Foldlab does not hide it.
        </li>
        <li>
          <strong>Fit / zoom</strong> only scale the page visually. The CSS viewport and pixel ratio the site
          sees never change.
        </li>
        <li>
          <strong>Centering</strong> is not possible through Chrome&apos;s APIs; the empty area beside the
          page is Chrome&apos;s own. An optional window-fit mode (Advanced) resizes the window instead.
        </li>
        <li>
          <strong>Screenshot export:</strong> captures are taken at the device&apos;s native resolution and
          resampled locally for 1×, 2× or custom sizes. They stay in this panel until you delete them.
        </li>
        <li>
          <strong>Accuracy:</strong> this simulates viewport, pixel ratio, touch, user agent and fold posture.
          It is not the real hardware or browser engine of the device.
        </li>
        <li>
          <strong>Keyboard:</strong> Tab / Shift+Tab to move, Space or Enter to press, arrow keys inside
          segmented controls and the device list, Esc to close dialogs.
        </li>
      </ul>
    </div>
  );
}
