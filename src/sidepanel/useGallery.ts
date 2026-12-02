import { useCallback, useEffect, useRef, useState } from 'react';
import { base64ToBlob, computeExportSize, renderExport, type ExportSettings } from '@/screenshots/export';
import { GALLERY_LIMITS, itemBytes, planEviction, totalBytes, type ShotItem } from '@/screenshots/gallery';
import type { ScreenshotResult } from '@/types/messages';

/**
 * In-memory screenshot gallery. Items live only in this panel (never persisted or uploaded). Object URLs are revoked
 * when an item is removed, evicted, or the panel unmounts.
 */
export function useGallery() {
  const [items, setItems] = useState<ShotItem[]>([]);
  const [baseline, setBaselineId] = useState<number | null>(null);
  const [comparison, setComparisonId] = useState<number | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const live = useRef<ShotItem[]>([]);
  const nextId = useRef(1);

  const commit = (next: ShotItem[]) => {
    live.current = next;
    setItems(next);
  };
  const revoke = (i: ShotItem) => URL.revokeObjectURL(i.out.url);

  useEffect(
    () => () => {
      for (const i of live.current) URL.revokeObjectURL(i.out.url);
      live.current = [];
    },
    [],
  );

  /** Resample/encode captures locally and add them (newest first). Throws on encode failure; nothing is added then. */
  const add = useCallback(
    async (results: ScreenshotResult[], settings: ExportSettings) => {
      const made: ShotItem[] = [];
      try {
        for (const r of results) {
          const { png, ...meta } = r;
          const source = base64ToBlob(png);
          const size = computeExportSize(r, settings);
          const blob = await renderExport(source, size, settings.format, settings.quality);
          made.push({
            id: nextId.current++,
            meta,
            source,
            out: {
              blob,
              url: URL.createObjectURL(blob),
              width: size.width,
              height: size.height,
              format: settings.format,
              quality: settings.quality,
              resolution: settings.resolution,
              upscaled: size.upscaled,
              limited: size.limited,
            },
          });
        }
      } catch (e) {
        for (const m of made) revoke(m);
        throw e;
      }
      const current = live.current;
      const keepIds = new Set([baseline, comparison]);
      const drop = new Set(
        planEviction(
          current.map((i) => ({ id: i.id, bytes: itemBytes(i), protected: keepIds.has(i.id) })),
          totalBytes(made),
          { maxItems: GALLERY_LIMITS.maxItems, maxBytes: GALLERY_LIMITS.maxBytes },
        ),
      );
      for (const i of current) if (drop.has(i.id)) revoke(i);
      commit([...made, ...current.filter((i) => !drop.has(i.id))]);
      if (drop.size) {
        setNotice(
          `Removed ${drop.size} older screenshot${drop.size > 1 ? 's' : ''} to stay within the memory limit.`,
        );
        setSelected((s) => s.filter((id) => !drop.has(id)));
        if (baseline !== null && drop.has(baseline)) setBaselineId(null);
        if (comparison !== null && drop.has(comparison)) setComparisonId(null);
      } else setNotice(null);
    },
    [baseline, comparison],
  );

  const remove = useCallback((id: number) => {
    const it = live.current.find((i) => i.id === id);
    if (it) revoke(it);
    commit(live.current.filter((i) => i.id !== id));
    setSelected((s) => s.filter((x) => x !== id));
    setBaselineId((b) => (b === id ? null : b));
    setComparisonId((c) => (c === id ? null : c));
  }, []);

  const clear = useCallback(() => {
    for (const i of live.current) revoke(i);
    commit([]);
    setSelected([]);
    setBaselineId(null);
    setComparisonId(null);
    setNotice(null);
  }, []);

  const toggleSelected = useCallback(
    (id: number) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])),
    [],
  );
  const selectAll = useCallback(() => setSelected(live.current.map((i) => i.id)), []);

  return {
    items,
    baseline,
    comparison,
    selected,
    notice,
    bytes: totalBytes(items),
    add,
    remove,
    clear,
    toggleSelected,
    selectAll,
    clearSelection: () => setSelected([]),
    setBaseline: (id: number | null) => {
      setBaselineId(id);
      if (id !== null && id === comparison) setComparisonId(null);
    },
    setComparison: (id: number | null) => {
      setComparisonId(id);
      if (id !== null && id === baseline) setBaselineId(null);
    },
    swap: () => {
      setBaselineId(comparison);
      setComparisonId(baseline);
    },
  };
}

export type Gallery = ReturnType<typeof useGallery>;
