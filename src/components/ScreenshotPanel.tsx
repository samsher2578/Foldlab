import { screenshotFilename } from '@/screenshots/capture';
import type { ScreenshotMode, ScreenshotResult } from '@/types/messages';
import { download } from './ui';

export interface Shot extends ScreenshotResult {
  key: number;
}

/** Decode a `data:image/png;base64,...` URL locally (no network API involved). */
function dataUrlToBlob(u: string): Blob {
  const [head, b64 = ''] = u.split(',');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: /data:([^;]+)/.exec(head ?? '')?.[1] ?? 'image/png' });
}

interface Props {
  running: boolean;
  busy: boolean;
  canFold: boolean;
  shots: Shot[];
  before: number | null;
  after: number | null;
  onCapture: (mode: ScreenshotMode) => void;
  onPin: (slot: 'before' | 'after', key: number) => void;
  onRemove: (key: number) => void;
}

export function ScreenshotPanel({
  running,
  busy,
  canFold,
  shots,
  before,
  after,
  onCapture,
  onPin,
  onRemove,
}: Props) {
  const b = shots.find((s) => s.key === before) ?? null;
  const a = shots.find((s) => s.key === after) ?? null;
  const save = (s: Shot) => download(screenshotFilename(s), dataUrlToBlob(s.dataUrl));
  return (
    <div
      className="stack"
      style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
      data-testid="screenshot-panel"
    >
      <div className="row">
        <button
          type="button"
          className="btn primary"
          disabled={!running || busy}
          onClick={() => onCapture('current')}
          data-testid="shot-current"
        >
          Current view
        </button>
        <button
          type="button"
          className="btn"
          disabled={!running || busy || !canFold}
          onClick={() => onCapture('folded')}
          data-testid="shot-folded"
          title="Temporarily switches to the folded state, captures, then restores"
        >
          Folded
        </button>
        <button
          type="button"
          className="btn"
          disabled={!running || busy}
          onClick={() => onCapture('unfolded')}
          data-testid="shot-unfolded"
          title="Temporarily switches to the unfolded state, captures, then restores"
        >
          Unfolded
        </button>
      </div>
      <div className="muted small">
        Screenshots are captured from the real tab, stay in this panel, and are never uploaded. Labels mark
        the device as simulated.
      </div>
      {shots.length === 0 ? (
        <div className="empty">No screenshots yet.</div>
      ) : (
        <div className="thumbs" data-testid="shot-list">
          {shots.map((s) => (
            <div className="thumb" key={s.key} data-testid="shot-item">
              <img src={s.dataUrl} alt={s.label} />
              <div className="small">
                {s.fold} · {s.orientation}
              </div>
              <div className="muted small">
                {s.width}×{s.height}px
              </div>
              <div className="row">
                <button
                  type="button"
                  className="btn"
                  onClick={() => onPin('before', s.key)}
                  aria-pressed={before === s.key}
                  title="Use as Before"
                >
                  A
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => onPin('after', s.key)}
                  aria-pressed={after === s.key}
                  title="Use as After"
                >
                  B
                </button>
                <button
                  type="button"
                  className="btn icon"
                  onClick={() => save(s)}
                  aria-label="Download screenshot"
                  title="Download PNG"
                >
                  ⬇
                </button>
                <button
                  type="button"
                  className="btn icon"
                  onClick={() => onRemove(s.key)}
                  aria-label="Remove screenshot"
                  title="Remove"
                >
                  ×
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {(b || a) && (
        <div className="compare" data-testid="shot-compare">
          {(
            [
              ['Before (A)', b],
              ['After (B)', a],
            ] as const
          ).map(([label, s]) => (
            <figure key={label}>
              <figcaption className="small muted">{label}</figcaption>
              {s ? (
                <img src={s.dataUrl} alt={`${label}: ${s.label}`} />
              ) : (
                <div className="empty">Pick a screenshot with {label.slice(-2, -1)}</div>
              )}
              {s && <figcaption className="small muted break">{s.label}</figcaption>}
            </figure>
          ))}
        </div>
      )}
    </div>
  );
}
