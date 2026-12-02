import { useEffect, useRef, useState } from 'react';
import { formatBytes } from '@/screenshots/export';
import { stateLabel, type ShotItem } from '@/screenshots/gallery';

interface Props {
  item: ShotItem;
  onClose: () => void;
  onDownload: () => void;
  onCopy?: (() => void) | undefined;
}

const STEPS = [0.1, 0.15, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.5, 2, 3, 4];

/** Modal preview with zoom in/out, fit and actual size. Images are shown with their own proportions. */
export function PreviewDialog({ item, onClose, onDownload, onCopy }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [zoom, setZoom] = useState<'fit' | number>('fit');
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => {
      if (d?.open) d.close();
    };
  }, []);
  const step = (dir: 1 | -1) => {
    const cur = zoom === 'fit' ? 0.5 : zoom;
    const next =
      dir > 0 ? STEPS.find((s) => s > cur + 1e-6) : [...STEPS].reverse().find((s) => s < cur - 1e-6);
    setZoom(next ?? cur);
  };
  const o = item.out;
  return (
    <dialog
      ref={ref}
      className="preview-dialog"
      aria-label={`Preview: ${item.meta.deviceName}, ${stateLabel(item.meta)}`}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      data-testid="shot-preview"
    >
      <div className="preview-head">
        <div className="small">
          <strong>{item.meta.deviceName}</strong> · {stateLabel(item.meta)} · {o.width}×{o.height} px ·{' '}
          {o.format.toUpperCase()} · {formatBytes(o.blob.size)}
        </div>
        <button type="button" className="btn sm" onClick={onClose} data-testid="preview-close">
          Close
        </button>
      </div>
      <div className="preview-tools row">
        <button type="button" className="btn sm" onClick={() => step(-1)} aria-label="Zoom out">
          Zoom out
        </button>
        <button type="button" className="btn sm" onClick={() => step(1)} aria-label="Zoom in">
          Zoom in
        </button>
        <button type="button" className="btn sm" aria-pressed={zoom === 'fit'} onClick={() => setZoom('fit')}>
          Fit
        </button>
        <button type="button" className="btn sm" aria-pressed={zoom === 1} onClick={() => setZoom(1)}>
          Actual size
        </button>
        <span className="muted small" data-testid="preview-zoom">
          {zoom === 'fit' ? 'Fit' : `${Math.round(zoom * 100)}%`}
        </span>
        <span className="spacer" />
        <button type="button" className="btn sm" onClick={onDownload}>
          Download
        </button>
        {onCopy && (
          <button type="button" className="btn sm" onClick={onCopy}>
            Copy
          </button>
        )}
      </div>
      <div className={`preview-stage${zoom === 'fit' ? ' fit' : ''}`}>
        <img
          src={o.url}
          alt={`${item.meta.deviceName} screenshot`}
          {...(zoom === 'fit' ? {} : { style: { width: o.width * zoom, maxWidth: 'none' } })}
        />
      </div>
    </dialog>
  );
}
