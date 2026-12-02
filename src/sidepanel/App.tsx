import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AuditIssue, AuditResult } from '@/audit/types';
import { AuditPanel, buildCompare, type AuditCompare } from '@/components/AuditPanel';
import { CustomDeviceForm } from '@/components/CustomDeviceForm';
import { DeviceInfo } from '@/components/DeviceInfo';
import { DevicePicker } from '@/components/DevicePicker';
import { DevicePreview } from '@/components/DevicePreview';
import { IconFitWindow, IconInfo, IconReload, IconRotate } from '@/components/icons';
import { ScreenshotPanel, type CaptureDims } from '@/components/ScreenshotPanel';
import { useGallery } from './useGallery';
import { Onboarding, HelpSection } from '@/components/Onboarding';
import { Banner, Section, Segmented } from '@/components/ui';
import { BUILT_IN_DEVICES, DEFAULT_DEVICE_ID } from '@/devices/profiles';
import { allDevices } from '@/devices/registry';
import type { DeviceProfile, FoldState } from '@/devices/types';
import { LIMITS } from '@/devices/validate';
import { defaultConfig, foldPatch, resolveEmulation, rotationPatch, shapeOf } from '@/emulation/resolve';
import { ZOOM_MAX, ZOOM_MIN, type SimulationConfig, type ZoomSetting } from '@/emulation/types';
import { pushRecent, toggleFavorite, type ThemePref } from '@/storage/preferences';
import type { ConfigPatch } from '@/types/messages';
import { describeRestriction } from '@/utils/url';
import { ApiError, call, errText } from './api';
import { usePanelGeometry, usePrefs, useSession, useTarget } from './hooks';

/** Usable area of the display the browser window is on (excludes menu bar / dock). */
const screenRect = () => {
  const sc = window.screen as Screen & { availLeft?: number; availTop?: number };
  return { left: sc.availLeft ?? 0, top: sc.availTop ?? 0, width: sc.availWidth, height: sc.availHeight };
};

const FOLD_LABEL: Record<FoldState, string> = {
  unfolded: 'Unfolded',
  'half-folded': 'Half-folded',
  folded: 'Folded',
};

type ZoomChoice = 'fit' | '1' | '0.75' | '0.5' | 'custom';
const zoomChoice = (z: ZoomSetting): ZoomChoice =>
  z === 'fit' ? 'fit' : z === 1 ? '1' : z === 0.75 ? '0.75' : z === 0.5 ? '0.5' : 'custom';

interface AuditState {
  tabId: number;
  result: AuditResult | null;
  compare: AuditCompare | null;
  highlighted: number[];
}

export function App() {
  const { target, loading } = useTarget();
  const tabId = target?.tabId ?? null;
  const rec = useSession(tabId);
  const { prefs, loaded, update: updatePrefs } = usePrefs();
  const geometry = usePanelGeometry();

  const [busyCount, setBusyCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [draftPatch, setDraftPatch] = useState<Partial<SimulationConfig>>({});
  const [urlInput, setUrlInput] = useState('');
  const urlDirty = useRef(false);
  const [vpW, setVpW] = useState('');
  const [vpH, setVpH] = useState('');
  const [vpDpr, setVpDpr] = useState('');
  const [vpError, setVpError] = useState<string | null>(null);
  const [customZoom, setCustomZoom] = useState('');
  const [customOpen, setCustomOpen] = useState(false);
  const [autoFitNote, setAutoFitNote] = useState<string | null>(null);
  const [debugHelp, setDebugHelp] = useState(false);
  const [uaDismissed, setUaDismissed] = useState<string | null>(null);
  const [auditState, setAuditState] = useState<AuditState>({
    tabId: -1,
    result: null,
    compare: null,
    highlighted: [],
  });
  const gallery = useGallery();
  const autoReloaded = useRef<string | null>(null);

  const busy = busyCount > 0;
  const running = rec !== null;

  // ---- theme --------------------------------------------------------------------------------
  useEffect(() => {
    const root = document.documentElement;
    if (prefs.theme === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', prefs.theme);
  }, [prefs.theme]);

  // ---- URL box follows the active tab until the user edits it --------------------------------
  const targetUrl = target?.url ?? '';
  useEffect(() => {
    if (!urlDirty.current) setUrlInput(targetUrl);
  }, [targetUrl, tabId]);

  // ---- derived config -----------------------------------------------------------------------
  const devices = useMemo(() => allDevices(prefs.customDevices), [prefs.customDevices]);
  const fallbackProfile =
    BUILT_IN_DEVICES.find((d) => d.id === DEFAULT_DEVICE_ID) ?? (BUILT_IN_DEVICES[0] as DeviceProfile);
  const profileFor = useCallback(
    (id: string): DeviceProfile => devices.find((d) => d.id === id) ?? fallbackProfile,
    [devices, fallbackProfile],
  );

  const config: SimulationConfig = useMemo(() => {
    if (rec) return rec.config;
    const base = defaultConfig(profileFor(prefs.lastDeviceId));
    return {
      ...base,
      touch: prefs.touch,
      userAgentMode: prefs.userAgentMode,
      zoom: prefs.zoom,
      ...draftPatch,
    };
  }, [rec, prefs, draftPatch, profileFor]);

  const profile = profileFor(config.profileId);
  const resolved = rec?.resolved ?? resolveEmulation(profile, config);
  const caps = rec?.capabilities;
  const foldableUnsupported = caps?.foldable === 'unsupported' && caps.dedicatedPosture !== 'supported';
  const customProfile = profile.custom ? profile : undefined;

  // ---- helpers ------------------------------------------------------------------------------
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusyCount((n) => n + 1);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      console.error('[foldlab]', e);
      setError(e instanceof ApiError ? e.message : errText(e));
      return undefined;
    } finally {
      setBusyCount((n) => n - 1);
    }
  }, []);

  const change = useCallback(
    async (patch: ConfigPatch, custom?: DeviceProfile) => {
      if (typeof patch.touch === 'boolean') updatePrefs((p) => ({ ...p, touch: patch.touch as boolean }));
      if (patch.userAgentMode)
        updatePrefs((p) => ({ ...p, userAgentMode: patch.userAgentMode as 'mobile' | 'desktop' }));
      if (patch.zoom !== undefined) updatePrefs((p) => ({ ...p, zoom: patch.zoom as ZoomSetting }));
      if (rec && tabId !== null) {
        await run(() => call({ type: 'update', tabId, patch, ...(custom ? { customProfile: custom } : {}) }));
      } else {
        setDraftPatch((d) => {
          const next: Partial<SimulationConfig> = { ...d };
          const { customViewport, customDpr, ...rest } = patch;
          Object.assign(next, rest);
          if (customViewport === null) delete next.customViewport;
          else if (customViewport) next.customViewport = customViewport;
          if (customDpr === null) delete next.customDpr;
          else if (customDpr !== undefined) next.customDpr = customDpr;
          return next;
        });
      }
    },
    [rec, tabId, run, updatePrefs],
  );

  const selectDevice = useCallback(
    async (id: string) => {
      const p = profileFor(id);
      updatePrefs((pr) => ({ ...pr, lastDeviceId: id, recents: pushRecent(pr.recents, id) }));
      setVpError(null);
      if (rec) {
        // A newly picked device starts in its own natural orientation (e.g. Surface Duo spans landscape-shaped).
        await change(
          {
            profileId: id,
            orientation: defaultConfig(p).orientation,
            customViewport: null,
            customDpr: null,
          },
          p.custom ? p : undefined,
        );
      } else {
        setDraftPatch({});
      }
    },
    [rec, change, profileFor, updatePrefs],
  );

  const start = useCallback(async () => {
    if (tabId === null) return;
    const res = await run(() =>
      call({
        type: 'start',
        tabId,
        config,
        ...(customProfile ? { customProfile } : {}),
        ...(geometry ? { geometry } : {}),
      }),
    );
    if (res) {
      updatePrefs((p) => ({
        ...p,
        lastDeviceId: config.profileId,
        recents: pushRecent(p.recents, config.profileId),
      }));
      setDraftPatch({});
    }
  }, [tabId, config, customProfile, geometry, run, updatePrefs]);

  const stop = useCallback(async () => {
    if (tabId === null) return;
    const res = await run(() => call({ type: 'stop', tabId }));
    setAuditState({ tabId, result: null, compare: null, highlighted: [] });
    if (res && res.warnings.length)
      setInfo(`Simulation stopped, but some cleanup steps reported: ${res.warnings.join('; ')}`);
    else if (res) setInfo('Simulation stopped. The tab is back to normal browser behavior.');
  }, [tabId, run]);

  const reset = useCallback(async () => {
    const base = defaultConfig(profile);
    setVpError(null);
    setVpW('');
    setVpH('');
    setVpDpr('');
    await change({
      fold: base.fold,
      orientation: base.orientation,
      touch: true,
      userAgentMode: 'mobile',
      zoom: 'fit',
      customViewport: null,
      customDpr: null,
    });
  }, [profile, change]);

  const navigate = async () => {
    if (tabId === null) return;
    const ok = await run(() => call({ type: 'navigate', tabId, url: urlInput }));
    if (ok === null) urlDirty.current = false;
  };
  const reloadTab = useCallback(
    () => (tabId !== null ? run(() => call({ type: 'reload', tabId, bypassCache: false })) : undefined),
    [tabId, run],
  );

  // ---- measured browser area: report panel geometry (never the emulated page) -----------------
  const calibrated = !!rec?.areaCalibration;
  useEffect(() => {
    if (!geometry || tabId === null || !calibrated) return;
    call({ type: 'geometry', tabId, geometry }).catch((e) =>
      console.error('[foldlab] geometry update failed', e),
    );
  }, [geometry, tabId, calibrated]);

  // ---- reload hint (only when genuinely needed); optional, user-enabled auto reload -----------
  const needsReload = !!rec?.needsReloadForUa;
  const uaKey = rec ? `${tabId}:${rec.config.userAgentMode}` : '';
  useEffect(() => {
    if (!needsReload || !prefs.autoReload || autoReloaded.current === uaKey) return;
    autoReloaded.current = uaKey;
    reloadTab();
  }, [needsReload, prefs.autoReload, uaKey, reloadTab]);

  const applyViewport = () => {
    const w = Number(vpW);
    const h = Number(vpH);
    const hasSize = vpW !== '' || vpH !== '';
    const hasDpr = vpDpr !== '';
    if (!hasSize && !hasDpr) return setVpError('Enter a width and height, a DPR, or both.');
    const patch: ConfigPatch = {};
    if (hasSize) {
      if (
        !Number.isInteger(w) ||
        !Number.isInteger(h) ||
        w < LIMITS.minCss ||
        h < LIMITS.minCss ||
        w > LIMITS.maxCss ||
        h > LIMITS.maxCss
      ) {
        return setVpError(
          `Width and height must be whole numbers between ${LIMITS.minCss} and ${LIMITS.maxCss}.`,
        );
      }
      patch.customViewport = { width: w, height: h };
    }
    if (hasDpr) {
      const d = Number(vpDpr);
      if (!(d >= LIMITS.minDpr && d <= LIMITS.maxDpr))
        return setVpError(`DPR must be between ${LIMITS.minDpr} and ${LIMITS.maxDpr}.`);
      patch.customDpr = d;
    }
    setVpError(null);
    change(patch);
  };

  const applyCustomZoom = () => {
    const pct = Number(customZoom);
    if (!(pct >= ZOOM_MIN * 100 && pct <= ZOOM_MAX * 100)) {
      setError(`Zoom must be between ${ZOOM_MIN * 100}% and ${ZOOM_MAX * 100}%.`);
      return;
    }
    change({ zoom: Math.round(pct) / 100 });
  };

  const geometryRef = useRef(geometry);
  useEffect(() => {
    geometryRef.current = geometry;
  }, [geometry]);

  /** Resize + center the browser window around the emulated page. `auto` = silent (no error banner). */
  const fitWindow = useCallback(
    async (auto = false): Promise<void> => {
      const g = geometryRef.current;
      if (tabId === null || !g) return;
      const callFit = () => call({ type: 'fitWindow', tabId, geometry: g, screen: screenRect() });
      const notify = (res: Awaited<ReturnType<typeof callFit>> | undefined) => {
        if (!res) return;
        let text: string | null = null;
        if (res.blankPx > 8) {
          text = `Chrome's minimum window width leaves about ${res.blankPx}px of empty space beside the page; Chrome gives extensions no way to center the page inside the window.`;
        } else if (res.clamped) {
          text = `The screen is smaller than the device, so the page is scaled to ${Math.round(res.scale * 100)}%.`;
        }
        // Automatic mode never opens banners: the explanation stays as a quiet line under the Auto switch.
        if (auto) setAutoFitNote(text);
        else if (text) setInfo(text);
      };
      if (!auto) return notify(await run(callFit));
      try {
        notify(await callFit());
      } catch (e) {
        // Expected, not an error: fullscreen/maximized windows cannot be resized, so opt-in auto-fit simply does
        // nothing there (no banner, no repeated warning). Anything else is a real failure and is surfaced.
        if (e instanceof ApiError && e.code === 'unsupported') return;
        console.error('[foldlab] auto-fit failed', e);
        setAutoFitNote(`Auto-fit failed: ${errText(e)}`);
      }
    },
    [tabId, run],
  );

  // Keep the window fitted + centered when the emulated viewport (device, fold, orientation, custom size) changes.
  const fitKey = rec?.resolved
    ? `${tabId}:${rec.resolved.width}x${rec.resolved.height}:${String(rec.config.zoom)}`
    : '';
  useEffect(() => {
    if (!fitKey || !prefs.autoFitWindow || !calibrated) return;
    const t = setTimeout(() => fitWindow(true), 350);
    return () => clearTimeout(t);
  }, [fitKey, prefs.autoFitWindow, calibrated, fitWindow]);
  const restoreWindow = () => tabId !== null && run(() => call({ type: 'restoreWindow', tabId }));

  // ---- audit --------------------------------------------------------------------------------
  const audit =
    auditState.tabId === tabId
      ? auditState
      : { tabId: tabId ?? -1, result: null, compare: null, highlighted: [] as number[] };
  const auditOptions = {
    viewport: { width: 0, height: 0 },
    hinge: null,
    webflow: prefs.webflowDiagnostics,
    maxIssues: prefs.maxIssues,
  };

  const runAudit = async () => {
    if (tabId === null) return;
    const result = await run(() => call({ type: 'audit', tabId, options: auditOptions }));
    if (result) setAuditState({ tabId, result, compare: null, highlighted: [] });
  };
  const runCompare = async () => {
    if (tabId === null) return;
    const res = await run(() => call({ type: 'auditCompare', tabId, options: auditOptions }));
    if (res)
      setAuditState({
        tabId,
        result: res.unfolded,
        compare: buildCompare(res.unfolded, res.folded),
        highlighted: [],
      });
  };
  const sendHighlight = async (ids: number[], issues: AuditIssue[]) => {
    if (tabId === null) return;
    const items = ids.length
      ? ids.map((id) => ({ id, severity: issues.find((i) => i.id === id)?.severity ?? 'info' }))
      : null;
    const ok = await run(() => call({ type: 'highlight', tabId, items }));
    if (ok === null) setAuditState((a) => ({ ...a, tabId, highlighted: ids }));
  };
  const toggleHighlight = (i: AuditIssue) => {
    const cur = new Set(audit.highlighted);
    if (cur.has(i.id)) cur.delete(i.id);
    else cur.add(i.id);
    sendHighlight([...cur], audit.result?.issues ?? []);
  };

  // ---- screenshots --------------------------------------------------------------------------
  const captureDims = (): CaptureDims[] => {
    const dimsOf = (label: string, fold?: FoldState): CaptureDims => {
      const patch = fold ? foldPatch(profile, config, fold) : null;
      const cfg: SimulationConfig = patch
        ? { ...config, fold: patch.fold ?? config.fold, orientation: patch.orientation ?? config.orientation }
        : config;
      const r = fold || !rec?.resolved ? resolveEmulation(profile, cfg) : rec.resolved;
      return {
        label,
        cssWidth: r.width,
        dpr: r.dpr,
        src: {
          cssWidth: r.width,
          cssHeight: r.height,
          width: Math.round(r.width * r.dpr),
          height: Math.round(r.height * r.dpr),
        },
      };
    };
    const m = prefs.captureMode;
    if (m === 'both') return [dimsOf('Unfolded', 'unfolded'), dimsOf('Folded', 'folded')];
    if (m === 'folded' || m === 'unfolded') return [dimsOf('', m)];
    const cur = dimsOf('');
    return m === 'full-page' ? [{ ...cur, src: null }] : [cur];
  };
  const capture = async () => {
    if (tabId === null) return;
    const mode = prefs.captureMode;
    const results = await run(() => call({ type: 'screenshot', tabId, mode }));
    if (!results) return;
    await run(() => gallery.add(results, prefs.screenshot));
  };

  // ---- render -------------------------------------------------------------------------------
  const statusClass = rec?.status === 'error' ? 'err' : running ? 'on' : '';
  const statusText = rec?.status === 'error' ? 'Error' : running ? 'Simulating' : 'Idle';
  const restricted = target?.restricted ?? true;
  const canStart = !running && tabId !== null && !restricted && !busy;
  const foldOptions = (['unfolded', 'half-folded', 'folded'] as FoldState[]).map((v) => {
    const supported = profile.postures.includes(v);
    const noPosture = v === 'half-folded' && foldableUnsupported;
    return {
      value: v,
      label: FOLD_LABEL[v],
      disabled: !supported || noPosture,
      title: !supported
        ? `${profile.model} does not support the ${v} state`
        : noPosture
          ? 'This Chrome version does not support posture/display-feature emulation'
          : FOLD_LABEL[v],
    };
  });
  const scalePct = Math.round((rec?.scale ?? 1) * 100);

  if (!loaded || loading)
    return (
      <div className="app">
        <main>
          <div className="empty">Loading…</div>
        </main>
      </div>
    );

  return (
    <div className="app">
      <header className="header">
        <span className="brand">Foldlab</span>
        <span className={`status ${statusClass}`} role="status" data-testid="status" aria-live="polite">
          <span className="dot" aria-hidden="true" />
          <span className="txt">
            {statusText}
            {running ? ` · ${profile.model}` : ''}
          </span>
        </span>
        <span className="spacer" />
        <button
          type="button"
          className="icon-btn"
          aria-label="About Chrome's debugging notice"
          aria-expanded={debugHelp}
          title="Why does Chrome show a debugging bar?"
          onClick={() => setDebugHelp((v) => !v)}
          data-testid="debug-info"
        >
          <IconInfo />
        </button>
        {running ? (
          <button
            type="button"
            className="btn danger"
            onClick={stop}
            disabled={busy}
            data-testid="stop"
            title="Stop the simulation and restore normal browser behavior"
          >
            Stop
          </button>
        ) : (
          <button
            type="button"
            className="btn primary"
            onClick={start}
            disabled={!canStart}
            data-testid="start"
            title={restricted ? 'This tab cannot be simulated' : 'Start simulating this tab'}
          >
            Start
          </button>
        )}
      </header>

      <main>
        {loaded && !prefs.onboardingSeen && (
          <Onboarding onDismiss={() => updatePrefs((p) => ({ ...p, onboardingSeen: true }))} />
        )}
        {debugHelp && (
          <div className="help" role="note" data-testid="debug-help">
            Foldlab emulates devices on your real tab through Chrome's debugger API. While it is attached
            Chrome shows a “started debugging this browser” bar. That notice is required by Chrome and is not
            hidden; Stop (or the bar's Cancel) removes all emulation.
          </div>
        )}
        {running && !prefs.debuggerNoteDismissed && (
          <Banner
            kind="info"
            compact
            onClose={() => updatePrefs((p) => ({ ...p, debuggerNoteDismissed: true }))}
            testId="debug-note"
          >
            Chrome's “debugging” bar is expected while simulating.
          </Banner>
        )}
        {error && (
          <Banner kind="error" compact onClose={() => setError(null)} testId="error-banner">
            {error}
          </Banner>
        )}
        {info && (
          <Banner kind="info" compact onClose={() => setInfo(null)} testId="info-banner">
            {info}
          </Banner>
        )}
        {rec?.status === 'error' && rec.lastError && (
          <Banner kind="error" compact>
            {rec.lastError} Try Reset, or Stop and Start again.
          </Banner>
        )}
        {needsReload && !prefs.autoReload && uaDismissed !== uaKey && (
          <Banner kind="warn" compact onClose={() => setUaDismissed(uaKey)} testId="ua-reload-banner">
            <span className="row">
              <span className="grow" style={{ flexBasis: 140 }}>
                Reload to send the {rec?.config.userAgentMode} user agent to the server.
              </span>
              <button
                type="button"
                className="btn sm"
                onClick={reloadTab}
                disabled={busy}
                data-testid="ua-reload"
              >
                Reload
              </button>
            </span>
          </Banner>
        )}
        {rec?.notices.map((n) => (
          <Banner key={n} kind="warn" compact>
            {n}
          </Banner>
        ))}

        {/* 2. Current website */}
        <div className="block" data-testid="section-website">
          {restricted && !running && target && (
            <Banner kind="warn" compact testId="restricted-banner">
              {describeRestriction(target.url)}
            </Banner>
          )}
          {!target && (
            <div className="empty">No browser tab found. Open a website in a normal Chrome window.</div>
          )}
          {target && (
            <form
              className="row nowrap"
              onSubmit={(e) => {
                e.preventDefault();
                navigate();
              }}
            >
              <label className="sr-only" htmlFor="url-input">
                Website address
              </label>
              <input
                id="url-input"
                type="text"
                className="grow"
                value={urlInput}
                title={target.title}
                placeholder="https://example.com or localhost:3000"
                spellCheck={false}
                onChange={(e) => {
                  urlDirty.current = true;
                  setUrlInput(e.target.value);
                }}
                data-testid="url-input"
              />
              <button type="submit" className="btn" disabled={busy || !urlInput.trim()} data-testid="url-go">
                Go
              </button>
              <button
                type="button"
                className="icon-btn bordered"
                onClick={reloadTab}
                disabled={busy}
                data-testid="reload"
                aria-label="Reload page"
                title="Reload page"
              >
                <IconReload />
              </button>
            </form>
          )}
        </div>

        {/* 3. Device picker */}
        <DevicePicker
          devices={devices}
          selected={profile}
          favorites={prefs.favorites}
          recents={prefs.recents}
          onSelect={selectDevice}
          onToggleFavorite={(id) =>
            updatePrefs((p) => ({ ...p, favorites: toggleFavorite(p.favorites, id) }))
          }
          onDeleteCustom={(id) => {
            updatePrefs((p) => ({
              ...p,
              customDevices: p.customDevices.filter((d) => d.id !== id),
              favorites: p.favorites.filter((f) => f !== id),
              recents: p.recents.filter((f) => f !== id),
              lastDeviceId: p.lastDeviceId === id ? DEFAULT_DEVICE_ID : p.lastDeviceId,
            }));
            if (config.profileId === id) setDraftPatch({});
          }}
        />

        {/* 4. Fold / posture   5. Rotation + viewport fitting */}
        <div className="block">
          <Segmented<FoldState>
            label="Fold state"
            value={resolved.fold}
            options={foldOptions}
            onChange={(v) => change(foldPatch(profile, config, v))}
            full
            testId="fold-seg"
          />
          <div className="view-row">
            <Segmented<'portrait' | 'landscape'>
              label="Orientation"
              value={resolved.orientation}
              options={[
                { value: 'portrait', label: 'Portrait' },
                { value: 'landscape', label: 'Landscape' },
              ]}
              onChange={(v) =>
                change({
                  orientation: v,
                  customViewport: config.customViewport
                    ? shapeOf(config.customViewport.width, config.customViewport.height) === v
                      ? config.customViewport
                      : { width: config.customViewport.height, height: config.customViewport.width }
                    : null,
                })
              }
              testId="orientation-seg"
            />
            <button
              type="button"
              className="icon-btn bordered"
              onClick={() => change(rotationPatch(config, rec?.resolved ?? null))}
              aria-label="Rotate 90 degrees"
              title="Rotate 90° (Alt+Shift+R)"
              data-testid="rotate"
            >
              <IconRotate />
            </button>
            <span className="spacer" />
            <button
              type="button"
              className="btn sm"
              onClick={reset}
              disabled={busy || !running}
              data-testid="reset"
              title="Restore this device's default fold, orientation, zoom and sizes"
            >
              Reset
            </button>
          </div>
          <div className="view-row" data-testid="view-controls">
            <Segmented<ZoomChoice>
              label="Viewing mode"
              value={customOpen ? 'custom' : zoomChoice(config.zoom)}
              options={[
                { value: 'fit', label: 'Fit', title: 'Fit to the available browser area' },
                { value: '1', label: '100%', title: 'Actual size' },
                { value: '0.75', label: '75%' },
                { value: '0.5', label: '50%' },
                { value: 'custom', label: 'Custom' },
              ]}
              onChange={(v) => {
                setCustomOpen(v === 'custom');
                if (v === 'fit') {
                  // Choosing Fit while already fitted = explicit "measure the real area again" (e.g. the debugging bar
                  // was dismissed, which changes the tab area but not the side panel).
                  if (config.zoom === 'fit' && running && geometry && tabId !== null)
                    run(() => call({ type: 'remeasure', tabId, geometry }));
                  else change({ zoom: 'fit' });
                } else if (v === 'custom') {
                  const cur = typeof config.zoom === 'number' ? config.zoom : (rec?.scale ?? 1);
                  setCustomZoom(String(Math.round(cur * 100)));
                  change({ zoom: Math.round(cur * 100) / 100 });
                } else change({ zoom: Number(v) });
              }}
              testId="zoom-seg"
            />
            {(customOpen || zoomChoice(config.zoom) === 'custom') && (
              <span className="row nowrap">
                <label className="sr-only" htmlFor="zoom-custom">
                  Custom zoom percent
                </label>
                <input
                  id="zoom-custom"
                  type="number"
                  min={ZOOM_MIN * 100}
                  max={ZOOM_MAX * 100}
                  style={{ width: 64 }}
                  value={customZoom}
                  onChange={(e) => setCustomZoom(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && applyCustomZoom()}
                  onBlur={applyCustomZoom}
                  data-testid="zoom-custom"
                />
                <span className="muted small">%</span>
              </span>
            )}
          </div>
        </div>

        {/* 6. Compact diagram   7. Viewport dimensions and DPR */}
        <div className="summary" data-testid="summary">
          <DevicePreview profile={profile} resolved={resolved} running={running} />
          <dl className="facts">
            <dt>Viewport</dt>
            <dd data-testid="facts-viewport">
              {resolved.width} × {resolved.height} CSS
            </dd>
            <dt>DPR</dt>
            <dd data-testid="facts-dpr">{resolved.dpr}</dd>
            <dt>Scale</dt>
            <dd data-testid="facts-scale">{running ? `${scalePct}%` : '—'}</dd>
            <dt>Orientation</dt>
            <dd>{resolved.orientation}</dd>
            <dt>Posture</dt>
            <dd>
              {resolved.fold}
              {resolved.segments > 1 ? ` · ${resolved.segments} segments` : ''}
            </dd>
          </dl>
        </div>

        {/* 8. Advanced emulation */}
        <Section title="Advanced emulation" id="section-advanced" defaultOpen={false}>
          <div className="row">
            <label className="check">
              <input
                type="checkbox"
                checked={config.touch}
                onChange={(e) => change({ touch: e.target.checked })}
                data-testid="touch-toggle"
              />{' '}
              Touch
            </label>
            <span className="muted small">User agent</span>
            <Segmented
              label="User agent"
              value={config.userAgentMode}
              options={[
                { value: 'mobile', label: 'Mobile' },
                { value: 'desktop', label: 'Desktop' },
              ]}
              onChange={(v) => change({ userAgentMode: v })}
              testId="ua-seg"
            />
          </div>
          <div className="row nowrap" role="group" aria-label="Custom viewport">
            <label className="field">
              Width
              <input
                type="number"
                placeholder={String(resolved.width)}
                value={vpW}
                onChange={(e) => setVpW(e.target.value)}
                data-testid="vp-w"
              />
            </label>
            <label className="field">
              Height
              <input
                type="number"
                placeholder={String(resolved.height)}
                value={vpH}
                onChange={(e) => setVpH(e.target.value)}
                data-testid="vp-h"
              />
            </label>
            <label className="field">
              DPR
              <input
                type="number"
                step="0.125"
                placeholder={String(resolved.dpr)}
                value={vpDpr}
                onChange={(e) => setVpDpr(e.target.value)}
                data-testid="vp-dpr"
              />
            </label>
          </div>
          {vpError && (
            <Banner kind="error" compact testId="vp-error">
              {vpError}
            </Banner>
          )}
          <div className="row">
            <button type="button" className="btn sm" onClick={applyViewport} data-testid="vp-apply">
              Apply custom size
            </button>
            <button
              type="button"
              className="btn sm"
              disabled={!config.customViewport && config.customDpr === undefined}
              onClick={() => {
                setVpW('');
                setVpH('');
                setVpDpr('');
                setVpError(null);
                change({ customViewport: null, customDpr: null });
              }}
              data-testid="vp-clear"
            >
              Use device size
            </button>
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={prefs.autoReload}
              onChange={(e) => updatePrefs((p) => ({ ...p, autoReload: e.target.checked }))}
              data-testid="auto-reload-toggle"
            />{' '}
            Reload automatically when the user agent changes
          </label>
          {prefs.autoReload && (
            <div className="muted small">
              This reloads the page, which discards unsaved form input. It is off by default.
            </div>
          )}
          <div className="group" data-testid="window-group">
            <div className="small">
              <strong>Browser window</strong> (optional)
            </div>
            <div className="muted small">
              Foldlab never resizes or moves your window unless you ask. Chrome cannot center the emulated
              page, so these options instead resize the window to the page. Fullscreen and maximized windows
              are left alone.
            </div>
            <div className="row">
              <span className="row nowrap">
                <label
                  className="check small"
                  title="Keep the browser window fitted to the page and centered on the screen. Resizes your window; the original size is restored on Stop."
                >
                  <input
                    type="checkbox"
                    checked={prefs.autoFitWindow}
                    onChange={(e) => updatePrefs((p) => ({ ...p, autoFitWindow: e.target.checked }))}
                    data-testid="auto-fit-toggle"
                  />{' '}
                  Fit window automatically
                </label>
                {rec?.windowRestore ? (
                  <button
                    type="button"
                    className="btn sm"
                    onClick={restoreWindow}
                    aria-label="Restore the original window size and position"
                    title="Restore the original window size and position (also happens on Stop)"
                    data-testid="restore-window"
                  >
                    Restore window
                  </button>
                ) : (
                  <button
                    type="button"
                    className="icon-btn bordered"
                    onClick={() => fitWindow(false)}
                    disabled={!running || busy || !calibrated || !geometry}
                    aria-label="Fit browser window to the device"
                    title={
                      calibrated
                        ? 'Resize the browser window so the page fills the area exactly (restored on Stop)'
                        : 'Needs the docked side panel to measure the browser area'
                    }
                    data-testid="fit-window"
                  >
                    <IconFitWindow />
                  </button>
                )}
              </span>
            </div>
            {autoFitNote && prefs.autoFitWindow && (
              <div className="muted small" role="status" data-testid="auto-fit-note">
                {autoFitNote}
              </div>
            )}
          </div>
          <hr className="hr" />
          <DeviceInfo profile={profile} resolved={resolved} rec={rec} />
          <details>
            <summary className="small muted" style={{ cursor: 'pointer' }}>
              Add a custom device…
            </summary>
            <div style={{ marginTop: 6 }}>
              <CustomDeviceForm
                onSave={(p) => {
                  updatePrefs((pr) => ({ ...pr, customDevices: [...pr.customDevices, p] }));
                  selectDevice(p.id);
                }}
              />
            </div>
          </details>
        </Section>

        {/* 9. Layout auditing */}
        <Section
          title="Layout audit"
          id="section-audit"
          defaultOpen={false}
          onToggle={(open) => {
            // Highlights are an overlay in the page: remove them when the audit section is closed.
            if (!open && audit.highlighted.length) sendHighlight([], audit.result?.issues ?? []);
          }}
        >
          <AuditPanel
            running={running}
            busy={busy}
            result={audit.result}
            compare={audit.compare}
            highlighted={new Set(audit.highlighted)}
            canCompare={profile.postures.includes('folded')}
            onRun={runAudit}
            onCompare={runCompare}
            onToggleHighlight={toggleHighlight}
            onHighlightAll={(issues) =>
              sendHighlight(
                issues.map((i) => i.id),
                audit.result?.issues ?? [],
              )
            }
            onClearHighlights={() => sendHighlight([], audit.result?.issues ?? [])}
          />
        </Section>

        {/* 10. Screenshots and reporting */}
        <Section title="Screenshots" id="section-shots" defaultOpen={false}>
          <ScreenshotPanel
            running={running}
            busy={busy}
            canFold={profile.postures.includes('folded')}
            mode={prefs.captureMode}
            onMode={(m) => updatePrefs((p) => ({ ...p, captureMode: m }))}
            settings={prefs.screenshot}
            onSettings={(st) => updatePrefs((p) => ({ ...p, screenshot: st }))}
            dims={captureDims()}
            gallery={gallery}
            onCapture={capture}
            onError={setError}
          />
        </Section>

        <Section title="Help" id="section-help" defaultOpen={false}>
          <HelpSection onShowIntro={() => updatePrefs((p) => ({ ...p, onboardingSeen: false }))} />
        </Section>

        <Section title="Settings" id="section-settings" defaultOpen={false}>
          <label className="field">
            Theme
            <select
              value={prefs.theme}
              onChange={(e) => updatePrefs((p) => ({ ...p, theme: e.target.value as ThemePref }))}
              data-testid="theme-select"
            >
              <option value="system">Match system</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={prefs.webflowDiagnostics}
              onChange={(e) => updatePrefs((p) => ({ ...p, webflowDiagnostics: e.target.checked }))}
              data-testid="webflow-toggle"
            />{' '}
            Webflow diagnostics in audits
          </label>
          <label className="field">
            Max audit findings
            <input
              type="number"
              min={10}
              max={200}
              value={prefs.maxIssues}
              onChange={(e) => updatePrefs((p) => ({ ...p, maxIssues: Number(e.target.value) }))}
            />
          </label>
          <div className="row">
            <button
              type="button"
              className="btn sm"
              onClick={() =>
                updatePrefs((p) => ({ ...p, favorites: [], recents: [], debuggerNoteDismissed: false }))
              }
            >
              Clear favorites and recents
            </button>
            <button
              type="button"
              className="btn sm"
              onClick={() => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })}
            >
              Keyboard shortcuts…
            </button>
          </div>
          <div className="muted small">
            Shortcuts: Alt+Shift+F start/stop · Alt+Shift+G cycle fold state · Alt+Shift+R rotate. Everything
            runs locally; nothing is sent anywhere.
          </div>
        </Section>
      </main>
    </div>
  );
}
