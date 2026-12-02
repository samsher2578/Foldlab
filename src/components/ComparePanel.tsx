import { useEffect, useRef, useState } from 'react';
import { comparability } from '@/screenshots/compare';
import {
  MAX_DIFF_PIXELS,
  renderComparison,
  renderDiff,
  type CompareMode,
} from '@/screenshots/compare-render';
import type { DiffStats } from '@/screenshots/compare';
import type { ShotItem } from '@/screenshots/gallery';
import { Segmented } from './ui';
import { download } from './ui';

interface Props {
  baseline: ShotItem | null;
  comparison: ShotItem | null;
  onSwap: () => void;
  onClear: () => void;
  onError: (m: string) => void;
}

export function ComparePanel({ baseline, comparison, onSwap, onClear, onError }: Props) {
  const [mode, setMode] = useState<CompareMode>('side');
  const [pos, setPos] = useState(50);
  const [diff, setDiff] = useState<{ url: string; stats: DiffStats; key: string } | null>(null);
  const [diffErr, setDiffErr] = useState<string | null>(null);
  const diffUrl = useRef<string | null>(null);

  const both = baseline && comparison ? { a: baseline, b: comparison } : null;
  const cmp = both ? comparability(both.a.meta, both.b.meta) : null;
  const tooBig = both ? both.a.meta.width * both.a.meta.height > MAX_DIFF_PIXELS : false;
  const diffAvailable = !!cmp?.ok && !tooBig;
  const key = both ? `${both.a.id}:${both.b.id}` : '';

  // when the diff becomes unavailable (swap to non-comparable, deletion) fall back to side-by-side
  const effectiveMode: CompareMode = mode === 'diff' && !diffAvailable ? 'side' : mode;

  useEffect(() => {
    if (effectiveMode !== 'diff' || !both) return;
    let cancelled = false;
    renderDiff(both.a, both.b)
      .then(({ blob, stats }) => {
        if (cancelled) return;
        const url = URL.createObjectURL(blob);
        if (diffUrl.current) URL.revokeObjectURL(diffUrl.current);
        diffUrl.current = url;
        setDiff({ url, stats, key });
        setDiffErr(null);
      })
      .catch((e) => {
        if (cancelled) return;
        console.error('[foldlab] diff failed', e);
        setDiffErr(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveMode, key, both?.a, both?.b]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      if (diffUrl.current) URL.revokeObjectURL(diffUrl.current);
    },
    [],
  );

  const exportImage = async () => {
    if (!both) return;
    try {
      const blob = await renderComparison(
        both.a,
        both.b,
        effectiveMode,
        effectiveMode === 'overlay' ? pos / 100 : pos / 100,
      );
      download(`foldlab-comparison-${effectiveMode}.png`, blob);
    } catch (e) {
      console.error('[foldlab] comparison export failed', e);
      onError(`Could not export the comparison: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const ratio = baseline ? `${baseline.meta.width} / ${baseline.meta.height}` : '1 / 1';
  return (
    <div className="compare-panel" data-testid="compare-panel">
      <div className="row">
        <strong className="small">Compare</strong>
        <span className="spacer" />
        <button type="button" className="btn sm" onClick={onSwap} disabled={!both} data-testid="compare-swap">
          Swap
        </button>
        <button type="button" className="btn sm" onClick={onClear} data-testid="compare-clear">
          Clear
        </button>
      </div>
      {!both ? (
        <div className="empty" data-testid="compare-hint">
          {baseline
            ? 'Now choose “Set as comparison” on another screenshot.'
            : 'Choose “Set as baseline” on a screenshot first.'}
        </div>
      ) : (
        <>
          <Segmented<CompareMode>
            label="Comparison view"
            value={effectiveMode}
            onChange={setMode}
            full
            testId="compare-mode"
            options={[
              { value: 'side', label: 'Side by side' },
              { value: 'slider', label: 'Slider' },
              { value: 'overlay', label: 'Overlay' },
              {
                value: 'diff',
                label: 'Difference',
                disabled: !diffAvailable,
                title: diffAvailable
                  ? 'Highlight pixels that differ (a visual difference, not a confirmed defect)'
                  : (cmp?.reason ?? 'These captures are too large to compare pixel by pixel.'),
              },
            ]}
          />
          {!diffAvailable && (
            <div className="muted small" data-testid="diff-unavailable">
              Pixel difference unavailable:{' '}
              {cmp?.ok ? 'the captures are too large to compare in the browser.' : cmp?.reason}
            </div>
          )}
          {effectiveMode === 'side' && (
            <div className="compare" data-testid="compare-side">
              {(
                [
                  ['Baseline', both.a],
                  ['Comparison', both.b],
                ] as const
              ).map(([label, s]) => (
                <figure key={label}>
                  <figcaption className="small muted">{label}</figcaption>
                  <img src={s.out.url} alt={`${label}: ${s.meta.deviceName}`} />
                  <figcaption className="small muted break">
                    {s.meta.fold} · {s.meta.orientation} · {s.out.width}×{s.out.height}
                  </figcaption>
                </figure>
              ))}
            </div>
          )}
          {(effectiveMode === 'slider' || effectiveMode === 'overlay') && (
            <>
              <div className="blend" style={{ aspectRatio: ratio }} data-testid={`compare-${effectiveMode}`}>
                <img src={both.a.out.url} alt={`Baseline: ${both.a.meta.deviceName}`} />
                <img
                  src={both.b.out.url}
                  alt={`Comparison: ${both.b.meta.deviceName}`}
                  style={
                    effectiveMode === 'overlay'
                      ? { opacity: pos / 100 }
                      : { clipPath: `inset(0 0 0 ${pos}%)` }
                  }
                />
                {effectiveMode === 'slider' && <div className="blend-line" style={{ left: `${pos}%` }} />}
              </div>
              <label className="field">
                {effectiveMode === 'slider' ? 'Before ↔ after' : `Comparison opacity ${pos}%`}
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={pos}
                  onChange={(e) => setPos(Number(e.target.value))}
                  aria-label={effectiveMode === 'slider' ? 'Slider position' : 'Comparison opacity'}
                />
              </label>
            </>
          )}
          {effectiveMode === 'diff' && (
            <div data-testid="compare-diff">
              {diffErr ? (
                <div className="muted small">{diffErr}</div>
              ) : diff && diff.key === key ? (
                <>
                  <img
                    className="diff-img"
                    src={diff.url}
                    alt="Visual difference between baseline and comparison"
                  />
                  <div className="small" data-testid="diff-stats">
                    {diff.stats.different.toLocaleString()} of {diff.stats.total.toLocaleString()} pixels
                    differ ({diff.stats.percent.toFixed(2)}%).
                  </div>
                  <div className="muted small">
                    A visual difference only: it can come from content, animation or timing, and is not a
                    confirmed defect.
                  </div>
                </>
              ) : (
                <div className="muted small">Calculating…</div>
              )}
            </div>
          )}
          <button type="button" className="btn sm" onClick={exportImage} data-testid="compare-export">
            Export comparison image
          </button>
        </>
      )}
    </div>
  );
}
