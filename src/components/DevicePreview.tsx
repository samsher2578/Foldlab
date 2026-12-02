import type { DeviceProfile } from '@/devices/types';
import type { ResolvedEmulation } from '@/emulation/types';

/**
 * Compact device ILLUSTRATION (not a live preview: the site renders in the real tab).
 * Reflects the active display (cover vs main), orientation, posture and segments. A dark hinge bar is drawn ONLY for
 * dual-screen devices that have a physical gap; flexible displays get a dashed fold line instead.
 */
export function DevicePreview({
  profile,
  resolved,
  running,
}: {
  profile: DeviceProfile;
  resolved: ResolvedEmulation;
  running: boolean;
}) {
  const BOX = 84;
  const s = Math.min(BOX / resolved.width, BOX / resolved.height);
  const w = Math.max(resolved.width * s, 20);
  const h = Math.max(resolved.height * s, 20);
  const pad = 4;
  const f = resolved.displayFeature;
  const gap = f && f.maskLength > 0 ? Math.max(f.maskLength * s, 3) : 0;
  const off = f ? f.offset * s : 0;
  const tri = profile.category === 'tri-fold' && resolved.display === 'main';
  const flexible = profile.displayKind === 'continuous';
  const panel = 'var(--accent-bg)';
  const edge = 'var(--border-strong)';
  const kind = tri
    ? 'tri-fold (illustrated with both folds; Chrome emulates one display feature at most)'
    : flexible
      ? 'flexible display'
      : 'dual-screen with hinge gap';

  const body = (() => {
    if (tri) {
      const a = w / 3;
      return (
        <>
          <rect x={pad} y={pad} width={w} height={h} rx={6} fill={panel} stroke={edge} strokeWidth={1.5} />
          {[a, a * 2].map((x) => (
            <line
              key={x}
              x1={pad + x}
              x2={pad + x}
              y1={pad}
              y2={pad + h}
              stroke="var(--text-muted)"
              strokeDasharray="3 3"
            />
          ))}
        </>
      );
    }
    if (!f)
      return (
        <rect x={pad} y={pad} width={w} height={h} rx={6} fill={panel} stroke={edge} strokeWidth={1.5} />
      );
    const vertical = f.orientation === 'vertical';
    const r1 = vertical
      ? { x: pad, y: pad, width: off, height: h }
      : { x: pad, y: pad, width: w, height: off };
    const r2 = vertical
      ? { x: pad + off + gap, y: pad, width: Math.max(w - off - gap, 0), height: h }
      : { x: pad, y: pad + off + gap, width: w, height: Math.max(h - off - gap, 0) };
    return (
      <>
        {flexible ? (
          <>
            <rect x={pad} y={pad} width={w} height={h} rx={6} fill={panel} stroke={edge} strokeWidth={1.5} />
            <line
              x1={vertical ? pad + off : pad}
              x2={vertical ? pad + off : pad + w}
              y1={vertical ? pad : pad + off}
              y2={vertical ? pad + h : pad + off}
              stroke="var(--text-muted)"
              strokeDasharray="3 3"
              strokeWidth={1.4}
            />
          </>
        ) : (
          <>
            <rect {...r1} rx={4} fill={panel} stroke={edge} strokeWidth={1.5} />
            <rect {...r2} rx={4} fill={panel} stroke={edge} strokeWidth={1.5} />
            <rect
              x={vertical ? pad + off : pad}
              y={vertical ? pad : pad + off}
              width={vertical ? gap : w}
              height={vertical ? h : gap}
              fill="var(--hinge)"
            />
          </>
        )}
      </>
    );
  })();

  return (
    <figure
      className="preview"
      data-testid="device-preview"
      aria-label="Device illustration, not a live preview"
    >
      <svg
        width={w + pad * 2}
        height={h + pad * 2}
        viewBox={`0 0 ${w + pad * 2} ${h + pad * 2}`}
        role="img"
        aria-label={`Illustration: ${resolved.display} display, ${resolved.orientation}, ${resolved.fold}, ${kind}, ${resolved.segments} segment${resolved.segments > 1 ? 's' : ''}`}
      >
        {body}
      </svg>
      <figcaption className="muted small">
        Illustration · {resolved.display === 'cover' ? 'cover' : 'main'} display
        {running ? '' : ' · not running'}
      </figcaption>
    </figure>
  );
}
