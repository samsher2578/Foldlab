import { useEffect, useMemo, useRef, useState } from 'react';
import {
  EXT,
  MAX_EXPORT_SIDE,
  computeExportSize,
  estimateBytes,
  formatBytes,
  renderExport,
  type ExportFormat,
  type ExportSettings,
  type SourceDims,
} from '@/screenshots/export';
import { screenshotFilename } from '@/screenshots/capture';
import { stateLabel, timeLabel, type ShotItem } from '@/screenshots/gallery';
import { makeZip, uniqueNames } from '@/screenshots/zip';
import type { Gallery } from '@/sidepanel/useGallery';
import type { ScreenshotMode } from '@/types/messages';
import { ComparePanel } from './ComparePanel';
import { PreviewDialog } from './PreviewDialog';
import { download } from './ui';

export interface CaptureDims {
  label: string;
  /** Source size of the capture; null for full page (height is only known at capture time). */
  src: SourceDims | null;
  /** Width-only information for full-page captures. */
  cssWidth: number;
  dpr: number;
}

interface Props {
  running: boolean;
  busy: boolean;
  canFold: boolean;
  mode: ScreenshotMode;
  onMode: (m: ScreenshotMode) => void;
  settings: ExportSettings;
  onSettings: (s: ExportSettings) => void;
  dims: CaptureDims[];
  gallery: Gallery;
  onCapture: () => void;
  onError: (message: string) => void;
}

const MODES: { value: ScreenshotMode; label: string; fold?: boolean }[] = [
  { value: 'current', label: 'Current viewport' },
  { value: 'unfolded', label: 'Unfolded viewport', fold: true },
  { value: 'folded', label: 'Folded viewport', fold: true },
  { value: 'both', label: 'Both folded and unfolded', fold: true },
  { value: 'full-page', label: 'Full page (scrolls the page)' },
];

export const fileNameOf = (i: ShotItem) =>
  screenshotFilename(i.meta, EXT[i.out.format], i.out.width, i.out.height);

/** Clipboard support is feature-detected: image/png via ClipboardItem. */
export const canCopyImage = () =>
  typeof ClipboardItem !== 'undefined' &&
  !!navigator.clipboard &&
  typeof navigator.clipboard.write === 'function';

export async function copyImage(i: ShotItem): Promise<void> {
  const png =
    i.out.format === 'png'
      ? i.out.blob
      : await renderExport(i.source, { width: i.out.width, height: i.out.height }, 'png', 1);
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
}

export function ScreenshotPanel({
  running,
  busy,
  canFold,
  mode,
  onMode,
  settings,
  onSettings,
  dims,
  gallery,
  onCapture,
  onError,
}: Props) {
  const [preview, setPreview] = useState<number | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [typed, setTyped] = useState<{ mode: string; text: string } | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  const set = (patch: Partial<ExportSettings>) => onSettings({ ...settings, ...patch });
  const customIsWidth = settings.customMode === 'width';

  // The text box shows what the user is typing for the current mode, else the stored setting.
  const customText =
    typed && typed.mode === settings.customMode
      ? typed.text
      : String(customIsWidth ? settings.customWidth : settings.customScale);
  const commitCustom = (text: string) => {
    setTyped({ mode: settings.customMode, text });
    const n = Number(text);
    if (customIsWidth && Number.isFinite(n) && n >= 16 && n <= MAX_EXPORT_SIDE)
      set({ customWidth: Math.round(n) });
    if (!customIsWidth && Number.isFinite(n) && n >= 0.1 && n <= 8)
      set({ customScale: Math.round(n * 100) / 100 });
  };

  const lines = useMemo(
    () =>
      dims.map((d) => {
        if (!d.src) {
          const probe = computeExportSize(
            {
              cssWidth: d.cssWidth,
              cssHeight: d.cssWidth,
              width: Math.round(d.cssWidth * d.dpr),
              height: Math.round(d.cssWidth * d.dpr),
            },
            settings,
          );
          return {
            label: d.label,
            text: `${probe.width} px wide × full page height`,
            size: null,
            upscaled: probe.upscaled,
            limited: probe.limited,
          };
        }
        const size = computeExportSize(d.src, settings);
        return {
          label: d.label,
          text: `${size.width} × ${size.height} px`,
          size,
          upscaled: size.upscaled,
          limited: size.limited,
        };
      }),
    [dims, settings],
  );

  const previewItem = gallery.items.find((i) => i.id === preview) ?? null;
  const baseline = gallery.items.find((i) => i.id === gallery.baseline) ?? null;
  const comparison = gallery.items.find((i) => i.id === gallery.comparison) ?? null;

  const doCopy = async (i: ShotItem) => {
    try {
      await copyImage(i);
      setCopied(i.id);
      clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(null), 1800);
    } catch (e) {
      console.error('[foldlab] copy failed', e);
      onError(`Could not copy the image: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const doDownload = (i: ShotItem) => download(fileNameOf(i), i.out.blob);
  const downloadSelected = async () => {
    const chosen = gallery.items.filter((i) => gallery.selected.includes(i.id));
    if (!chosen.length) return;
    try {
      const names = uniqueNames(chosen.map(fileNameOf));
      const entries = await Promise.all(
        chosen.map(async (i, k) => ({
          name: names[k] as string,
          data: new Uint8Array(await i.out.blob.arrayBuffer()),
        })),
      );
      const zip = makeZip(entries);
      download('foldlab-screenshots.zip', new Blob([zip as BlobPart], { type: 'application/zip' }));
    } catch (e) {
      console.error('[foldlab] zip failed', e);
      onError(`Could not create the ZIP: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const total = gallery.items.length;
  return (
    <div className="stack" data-testid="screenshot-panel">
      <div className="shot-form">
        <label className="field">
          Capture
          <select
            value={mode}
            onChange={(e) => onMode(e.target.value as ScreenshotMode)}
            data-testid="shot-mode"
          >
            {MODES.map((m) => (
              <option key={m.value} value={m.value} disabled={m.fold && !canFold && m.value !== 'unfolded'}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Export size
          <select
            value={settings.resolution}
            onChange={(e) => set({ resolution: e.target.value as ExportSettings['resolution'] })}
            data-testid="shot-resolution"
          >
            <option value="1x">1× – CSS viewport size (default)</option>
            <option value="2x">2× – high resolution</option>
            <option value="native">Native – simulated device pixel ratio</option>
            <option value="custom">Custom…</option>
          </select>
        </label>
        {settings.resolution === 'custom' && (
          <div className="row nowrap">
            <select
              aria-label="Custom size type"
              value={settings.customMode}
              onChange={(e) => set({ customMode: e.target.value as ExportSettings['customMode'] })}
              data-testid="shot-custom-mode"
            >
              <option value="width">Width (px)</option>
              <option value="scale">Scale (×)</option>
            </select>
            <input
              type="number"
              aria-label={customIsWidth ? 'Custom export width in pixels' : 'Custom export scale'}
              value={customText}
              min={customIsWidth ? 16 : 0.1}
              max={customIsWidth ? MAX_EXPORT_SIDE : 8}
              step={customIsWidth ? 10 : 0.25}
              style={{ width: 84 }}
              onChange={(e) => commitCustom(e.target.value)}
              data-testid="shot-custom-value"
            />
          </div>
        )}
        <div className="row nowrap">
          <label className="field grow">
            Format
            <select
              value={settings.format}
              onChange={(e) => set({ format: e.target.value as ExportFormat })}
              data-testid="shot-format"
            >
              <option value="png">PNG (lossless)</option>
              <option value="jpeg">JPEG</option>
              <option value="webp">WebP</option>
            </select>
          </label>
          {settings.format !== 'png' && (
            <label className="field grow">
              Quality {Math.round(settings.quality * 100)}%
              <input
                type="range"
                min={10}
                max={100}
                step={1}
                value={Math.round(settings.quality * 100)}
                onChange={(e) => set({ quality: Number(e.target.value) / 100 })}
                data-testid="shot-quality"
              />
            </label>
          )}
        </div>
      </div>

      <div className="export-preview" role="status" aria-live="polite" data-testid="export-dims">
        <div className="small muted">Output size</div>
        {lines.map((l) => (
          <div key={l.label} className="small">
            <strong>{l.label ? `${l.label}: ` : ''}</strong>
            <span data-testid="export-dims-value">{l.text}</span>
            {l.size && (
              <span className="muted">
                {' '}
                · ≈ {formatBytes(estimateBytes(l.size, settings.format, settings.quality))}
              </span>
            )}
            {l.upscaled && (
              <span
                className="tag warn"
                data-testid="export-upscaled"
                title="Larger than the captured pixels: the image is enlarged, so it has no extra detail."
              >
                Upscaled
              </span>
            )}
            {l.limited && (
              <span
                className="tag warn"
                title="Reduced to stay within safe image-size limits (aspect ratio kept)."
              >
                Size limited
              </span>
            )}
          </div>
        ))}
        <div className="muted small">
          Captured once at the device&apos;s native resolution, then resampled locally. The simulated viewport
          and pixel ratio are never changed. File sizes are estimates; the exact size shows after capture.
        </div>
      </div>

      <button
        type="button"
        className="btn primary"
        disabled={!running || busy}
        onClick={onCapture}
        data-testid="shot-capture"
        title={running ? 'Capture a screenshot of the page content only' : 'Start the simulation first'}
      >
        {busy ? 'Working…' : 'Take screenshot'}
      </button>

      {gallery.notice && (
        <div className="muted small" role="status" data-testid="gallery-notice">
          {gallery.notice}
        </div>
      )}

      {total === 0 ? (
        <div className="empty" data-testid="shot-empty">
          No screenshots yet. They stay in this panel and are never uploaded.
        </div>
      ) : (
        <>
          <div className="row gallery-bar">
            <span className="small muted">
              {total} screenshot{total === 1 ? '' : 's'} · {formatBytes(gallery.bytes)} in memory
            </span>
            <span className="spacer" />
            <button type="button" className="btn sm" onClick={gallery.selectAll}>
              Select all
            </button>
            {gallery.selected.length > 0 && (
              <>
                <button
                  type="button"
                  className="btn sm"
                  onClick={downloadSelected}
                  data-testid="shot-download-selected"
                >
                  Download {gallery.selected.length} (ZIP)
                </button>
                <button type="button" className="btn sm" onClick={gallery.clearSelection}>
                  Deselect
                </button>
              </>
            )}
            {confirmClear ? (
              <span className="row nowrap" role="alert">
                <span className="small">Delete all {total}?</span>
                <button
                  type="button"
                  className="btn sm danger"
                  onClick={() => {
                    gallery.clear();
                    setConfirmClear(false);
                    setPreview(null);
                  }}
                  data-testid="shot-clear-confirm"
                >
                  Yes, delete
                </button>
                <button type="button" className="btn sm" onClick={() => setConfirmClear(false)}>
                  Cancel
                </button>
              </span>
            ) : (
              <button
                type="button"
                className="btn sm"
                onClick={() => setConfirmClear(true)}
                data-testid="shot-clear"
              >
                Clear all…
              </button>
            )}
          </div>
          <ul className="shot-list" data-testid="shot-list">
            {gallery.items.map((i) => {
              const isBase = i.id === gallery.baseline;
              const isComp = i.id === gallery.comparison;
              return (
                <li
                  key={i.id}
                  className={`shot-card${isBase ? ' is-base' : ''}${isComp ? ' is-comp' : ''}`}
                  data-testid="shot-item"
                >
                  <label className="shot-check">
                    <input
                      type="checkbox"
                      checked={gallery.selected.includes(i.id)}
                      onChange={() => gallery.toggleSelected(i.id)}
                      aria-label={`Select ${i.meta.deviceName} ${stateLabel(i.meta)}`}
                    />
                  </label>
                  <button
                    type="button"
                    className="shot-thumb"
                    onClick={() => setPreview(i.id)}
                    aria-label={`Preview ${i.meta.deviceName}, ${stateLabel(i.meta)}`}
                    title="Click to enlarge"
                  >
                    <img src={i.out.url} alt="" />
                  </button>
                  <div className="shot-meta small">
                    <div>
                      <strong>{i.meta.deviceName}</strong>
                      {isBase && <span className="tag ok">Baseline</span>}
                      {isComp && <span className="tag info">Comparison</span>}
                    </div>
                    <div>
                      {stateLabel(i.meta)}
                      {i.meta.fullPage ? ' · Full page' : ''}
                    </div>
                    <div className="muted">
                      CSS viewport {i.meta.cssWidth}×{i.meta.cssHeight}
                      {i.meta.fullPage && i.meta.documentCssHeight
                        ? ` (page ${i.meta.documentCssHeight}px tall)`
                        : ''}
                    </div>
                    <div data-testid="shot-dims">
                      {i.out.width}×{i.out.height} px · {i.out.format.toUpperCase()} ·{' '}
                      {formatBytes(i.out.blob.size)}
                      {i.out.upscaled && <span className="tag warn">Upscaled</span>}
                    </div>
                    <div className="muted">{timeLabel(i.meta.capturedAt)}</div>
                    {i.meta.truncated && (
                      <div className="warn-text">
                        Page was longer than the capture limit; the bottom is cut off.
                      </div>
                    )}
                  </div>
                  <div className="shot-actions">
                    <button type="button" className="btn sm" onClick={() => setPreview(i.id)}>
                      Preview
                    </button>
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => doDownload(i)}
                      data-testid="shot-download"
                    >
                      Download
                    </button>
                    {canCopyImage() && (
                      <button type="button" className="btn sm" onClick={() => doCopy(i)}>
                        {copied === i.id ? 'Copied' : 'Copy'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn sm"
                      aria-pressed={isBase}
                      onClick={() => gallery.setBaseline(isBase ? null : i.id)}
                    >
                      {isBase ? 'Unset baseline' : 'Set as baseline'}
                    </button>
                    <button
                      type="button"
                      className="btn sm"
                      aria-pressed={isComp}
                      onClick={() => gallery.setComparison(isComp ? null : i.id)}
                    >
                      {isComp ? 'Unset comparison' : 'Set as comparison'}
                    </button>
                    <button
                      type="button"
                      className="btn sm danger"
                      onClick={() => gallery.remove(i.id)}
                      data-testid="shot-delete"
                    >
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {(baseline || comparison) && (
        <ComparePanel
          baseline={baseline}
          comparison={comparison}
          onSwap={gallery.swap}
          onClear={() => {
            gallery.setBaseline(null);
            gallery.setComparison(null);
          }}
          onError={onError}
        />
      )}

      {previewItem && (
        <PreviewDialog
          item={previewItem}
          onClose={() => setPreview(null)}
          onDownload={() => doDownload(previewItem)}
          onCopy={canCopyImage() ? () => doCopy(previewItem) : undefined}
        />
      )}
    </div>
  );
}
