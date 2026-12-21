import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  breakpointOf,
  CATEGORY_LABEL,
  groupDevices,
  matchesFilter,
  matchesQuery,
  type Breakpoint,
  type CategoryFilter,
} from '@/devices/search';
import type { DeviceProfile } from '@/devices/types';
import { IconCheck, IconChevron, IconSearch, IconStar, IconTrash } from './icons';

/** The list only shows devices of the selected tag (Mobile / Fold / Tab); these chips narrow it further. */
const FILTERS: Record<Breakpoint, { id: CategoryFilter; label: string }[]> = {
  mobile: [
    { id: 'all', label: 'All' },
    { id: 'favorites', label: '★ Favorites' },
  ],
  tablet: [
    { id: 'all', label: 'All' },
    { id: 'favorites', label: '★ Favorites' },
  ],
  fold: [
    { id: 'all', label: 'All' },
    { id: 'favorites', label: '★ Favorites' },
    { id: 'book-foldable', label: CATEGORY_LABEL['book-foldable'] },
    { id: 'flip-foldable', label: CATEGORY_LABEL['flip-foldable'] },
    { id: 'dual-screen', label: CATEGORY_LABEL['dual-screen'] },
    { id: 'tri-fold', label: CATEGORY_LABEL['tri-fold'] },
  ],
};

const SEARCH_HINT: Record<Breakpoint, string> = {
  mobile: 'Search phones…',
  fold: 'Search foldables: Fold7, Flip 7, Duo…',
  tablet: 'Search tablets…',
};

const VERIFY_LABEL: Record<string, string> = {
  verified: 'verified',
  'physical-verified': 'specs ✓',
  'css-verified': 'css ✓',
  estimated: 'estimated',
  unverified: 'custom',
};

interface Props {
  devices: DeviceProfile[];
  selected: DeviceProfile;
  favorites: string[];
  recents: string[];
  onSelect: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onDeleteCustom: (id: string) => void;
}

export function DevicePicker({
  devices,
  selected,
  favorites,
  recents,
  onSelect,
  onToggleFavorite,
  onDeleteCustom,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<CategoryFilter>('all');
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  const scope = breakpointOf(selected);
  const filters = FILTERS[scope];
  const scoped = useMemo(() => devices.filter((d) => breakpointOf(d) === scope), [devices, scope]);
  // A filter that does not exist under the new tag falls back to "All".
  const activeFilter = filters.some((f) => f.id === filter) ? filter : 'all';

  const filtered = useMemo(
    () => scoped.filter((d) => matchesFilter(d, activeFilter, favorites) && matchesQuery(d, query)),
    [scoped, activeFilter, favorites, query],
  );
  const groups = useMemo(() => groupDevices(filtered), [filtered]);
  const byId = useMemo(() => new Map(scoped.map((d) => [d.id, d])), [scoped]);
  const recentDevices = recents
    .map((id) => byId.get(id))
    .filter(
      (d): d is DeviceProfile =>
        !!d && d.id !== selected.id && matchesQuery(d, query) && matchesFilter(d, activeFilter, favorites),
    );

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };
  const choose = (id: string) => {
    onSelect(id);
    setOpen(false);
    setQuery('');
    triggerRef.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [...(rootRef.current?.querySelectorAll<HTMLElement>('[data-pick]') ?? [])];
    if (!items.length) return;
    e.preventDefault();
    const i = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'ArrowDown' ? (i + 1) % items.length : (i <= 0 ? items.length : i) - 1;
    items[next]?.focus();
  };

  const row = (d: DeviceProfile, testId: string) => (
    <div
      key={testId}
      className={`pick-row${d.id === selected.id ? ' selected' : ''}`}
      role="option"
      aria-selected={d.id === selected.id}
    >
      <button type="button" className="pick" data-pick data-testid={testId} onClick={() => choose(d.id)}>
        <span className="pick-name">
          {d.id === selected.id && <IconCheck />}
          {d.model}
        </span>
        <span className="pick-meta">
          {scope === 'fold' ? `${CATEGORY_LABEL[d.custom ? 'custom' : d.category]} · ` : ''}
          {d.main.css.width}×{d.main.css.height} ·{' '}
          {d.availability === 'conceptual' ? 'concept' : (d.releaseYear ?? '—')} ·{' '}
          {VERIFY_LABEL[d.verification] ?? d.verification}
          {d.emulation === 'partial' ? ' · partial' : ''}
        </span>
      </button>
      {d.custom && (
        <button
          type="button"
          className="icon-btn"
          aria-label={`Delete custom device ${d.model}`}
          title="Delete custom device"
          onClick={() => onDeleteCustom(d.id)}
        >
          <IconTrash />
        </button>
      )}
      <button
        type="button"
        className="icon-btn star"
        aria-pressed={favorites.includes(d.id)}
        aria-label={`${favorites.includes(d.id) ? 'Remove' : 'Add'} ${d.model} ${favorites.includes(d.id) ? 'from' : 'to'} favorites`}
        title="Favorite"
        onClick={() => onToggleFavorite(d.id)}
      >
        <IconStar filled={favorites.includes(d.id)} />
      </button>
    </div>
  );

  return (
    <div className="picker" ref={rootRef} onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        className="picker-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((o) => !o)}
        data-testid="device-trigger"
      >
        <span className="picker-current">
          <strong>
            {selected.manufacturer === 'Custom' ? '' : `${selected.manufacturer} `}
            {selected.model}
          </strong>
          <span className="muted small">
            {CATEGORY_LABEL[selected.custom ? 'custom' : selected.category]} · {selected.main.css.width}×
            {selected.main.css.height} CSS
          </span>
        </span>
        <IconChevron open={open} />
      </button>

      {open && (
        <div className="picker-pop" data-testid="device-popover">
          <div className="picker-search">
            <IconSearch />
            <label className="sr-only" htmlFor={`${listId}-q`}>
              Search devices
            </label>
            <input
              id={`${listId}-q`}
              ref={searchRef}
              type="search"
              placeholder={SEARCH_HINT[scope]}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              data-testid="device-search"
              autoComplete="off"
              spellCheck={false}
            />
            <span className="muted small nowrap" data-testid="device-count" aria-live="polite">
              {filtered.length}
            </span>
          </div>
          <div className="chips" role="group" aria-label="Device type">
            {filters.map((f) => (
              <button
                key={f.id}
                type="button"
                className="chip"
                aria-pressed={activeFilter === f.id}
                onClick={() => setFilter(f.id)}
                data-testid={`filter-${f.id}`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div
            className="picker-list"
            role="listbox"
            id={listId}
            aria-label="Devices"
            data-testid="device-list"
          >
            {filtered.length === 0 && (
              <div className="empty" data-testid="device-empty">
                No device matches{query ? ` “${query}”` : ''}
                {activeFilter !== 'all' ? ' in this filter' : ''}.
                <div>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setQuery('');
                      setFilter('all');
                    }}
                  >
                    Clear search and filters
                  </button>
                </div>
              </div>
            )}
            {!query && recentDevices.length > 0 && (
              <div data-testid="recent-devices">
                <div className="grp">Recent</div>
                {recentDevices.map((d) => row(d, `recent-${d.id}`))}
              </div>
            )}
            {groups.map((g) => (
              <div key={g.manufacturer}>
                <div className="grp">{g.manufacturer}</div>
                {g.families.map((f) => (
                  <div key={f.family}>
                    {g.families.length > 1 && <div className="sub-grp">{f.family}</div>}
                    {f.devices.map((d) => row(d, `device-${d.id}`))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
