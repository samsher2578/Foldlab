import type { DeviceProfile } from '@/devices/types';
import type { ResolvedEmulation, SessionRecord } from '@/emulation/types';
import { Badge } from './ui';

const VERIFY_HELP: Record<string, string> = {
  verified: 'Physical specs AND the CSS viewport/DPR come from named sources.',
  'physical-verified':
    'Physical resolution and diagonal matched a fetched page. The CSS viewport/DPR are DERIVED (physical / dpr), not stated by a source.',
  'css-verified':
    'The CSS viewport/DPR come from a named source (e.g. Chrome DevTools preset). Physical specs were not confirmed.',
  estimated: 'Recalled or only partly confirmed; CSS viewport/DPR are derived or approximate.',
  unverified: 'User-defined values.',
};

export function DeviceInfo({
  profile,
  resolved,
  rec,
}: {
  profile: DeviceProfile;
  resolved: ResolvedEmulation;
  rec: SessionRecord | null;
}) {
  const spec = profile[resolved.display];
  return (
    <div className="block" data-testid="device-info">
      <div className="row">
        <strong>
          {profile.manufacturer === 'Custom' ? '' : `${profile.manufacturer} `}
          {profile.model}
        </strong>
        <Badge kind={profile.verification} title={VERIFY_HELP[profile.verification]}>
          {profile.verification}
        </Badge>
        {profile.postures.length > 1 && (
          <Badge title="Continuous = one flexible panel with a fold crease; dual-screen = two panels with a physical hinge gap">
            {profile.displayKind}
          </Badge>
        )}
        {profile.availability === 'conceptual' && (
          <Badge
            kind="warning"
            title="A generic profile for experimenting with layouts. It is not a real product."
          >
            conceptual
          </Badge>
        )}
        {profile.emulation === 'partial' && (
          <Badge kind="warning" title={profile.emulationNote}>
            partial emulation
          </Badge>
        )}
      </div>
      <dl className="kv">
        <dt>Viewport</dt>
        <dd data-testid="info-viewport">
          {resolved.width} × {resolved.height} CSS px @ {resolved.dpr}x
        </dd>
        <dt>Physical</dt>
        <dd>
          {spec.resolution.width} × {spec.resolution.height} px
          {spec.diagonalInches ? ` · ${spec.diagonalInches}"` : ''} (
          {resolved.display === 'cover' ? 'cover / single' : 'main / spanned'})
        </dd>
        <dt>Fold state</dt>
        <dd>
          {resolved.fold}
          {resolved.posture === 'folded' ? ' (CSS device-posture: folded)' : ''}
        </dd>
        <dt>Segments</dt>
        <dd>
          {resolved.segments}
          {resolved.displayFeature
            ? ` · ${resolved.displayFeature.orientation} ${resolved.displayFeature.maskLength > 0 ? `hinge gap ${resolved.displayFeature.maskLength} CSS px` : 'fold line (no gap)'} at ${resolved.displayFeature.offset}px`
            : ''}
        </dd>
        {rec && (
          <>
            <dt>Tab scale</dt>
            <dd>{Math.round(rec.scale * 100)}%</dd>
          </>
        )}
        {profile.physicalSource && (
          <>
            <dt>Physical ✓</dt>
            <dd>
              <a href={profile.physicalSource.url} target="_blank" rel="noopener noreferrer">
                {profile.physicalSource.label}
              </a>{' '}
              ({profile.physicalSource.checkedOn})
            </dd>
          </>
        )}
        {profile.cssSource && (
          <>
            <dt>CSS ✓</dt>
            <dd>
              <a href={profile.cssSource.url} target="_blank" rel="noopener noreferrer">
                {profile.cssSource.label}
              </a>{' '}
              ({profile.cssSource.checkedOn})
            </dd>
          </>
        )}
        <dt>Data quality</dt>
        <dd data-testid="info-quality">
          <ul className="plain">
            <li>
              Hardware specs:{' '}
              {profile.custom
                ? 'user-defined'
                : profile.availability === 'conceptual'
                  ? 'none (not a real product)'
                  : profile.physicalSource
                    ? 'official / documented source'
                    : 'not confirmed'}
            </li>
            <li>
              CSS viewport:{' '}
              {profile.custom
                ? 'user-defined'
                : profile.cssSource
                  ? 'measured (stated by a source)'
                  : 'estimated (physical ÷ DPR)'}
            </li>
            <li>
              Release:{' '}
              {profile.custom
                ? 'n/a'
                : profile.availability === 'conceptual'
                  ? 'conceptual / experimental'
                  : profile.releaseEvidence === 'manufacturer'
                    ? 'confirmed by the manufacturer'
                    : profile.releaseEvidence === 'third-party'
                      ? 'reported by third-party sources only'
                      : 'not individually recorded'}
            </li>
            <li>
              Emulation:{' '}
              {profile.availability === 'conceptual' && profile.category !== 'desktop'
                ? 'experimental'
                : profile.emulation === 'partial'
                  ? 'partial'
                  : 'full (Chrome device metrics + posture)'}
            </li>
          </ul>
        </dd>
        <dt>Source</dt>
        <dd>
          <a href={profile.source.url} target="_blank" rel="noopener noreferrer">
            {profile.source.label}
          </a>
        </dd>
      </dl>
      {profile.emulationNote && <div className="muted small">{profile.emulationNote}</div>}
      {profile.notes && <div className="muted small">{profile.notes}</div>}
      {resolved.notes.map((n) => (
        <div key={n} className="muted small">
          {n}
        </div>
      ))}
    </div>
  );
}
