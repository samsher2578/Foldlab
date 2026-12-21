import { breakpointOf, BREAKPOINTS, POPULAR, type Breakpoint } from '@/devices/search';
import type { DeviceProfile } from '@/devices/types';

interface Props {
  devices: DeviceProfile[];
  selected: DeviceProfile;
  recents: string[];
  onSelect: (id: string) => void;
}

/** Breakpoint tags (Mobile / Fold / Tab). Picking a tag selects your most recent device of that kind, else the default one. */
export function BreakpointBar({ devices, selected, recents, onSelect }: Props) {
  const active = breakpointOf(selected);
  const byId = new Map(devices.map((d) => [d.id, d]));
  const pick = (bp: Breakpoint) => {
    if (bp === active) return;
    const recent = recents.find((id) => {
      const d = byId.get(id);
      return !!d && breakpointOf(d) === bp;
    });
    const id = recent ?? POPULAR[bp][0];
    if (id) onSelect(id);
  };
  return (
    <div className="block" data-testid="breakpoints">
      <div className="bp-tags" role="group" aria-label="Breakpoint">
        {BREAKPOINTS.map((b) => (
          <button
            key={b.id}
            type="button"
            className="chip"
            aria-pressed={active === b.id}
            onClick={() => pick(b.id)}
            data-testid={`bp-${b.id}`}
          >
            {b.label}
          </button>
        ))}
      </div>
    </div>
  );
}
