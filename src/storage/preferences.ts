import { DEFAULT_DEVICE_ID } from '@/devices/profiles';
import type { DeviceProfile } from '@/devices/types';
import { validateDeviceProfile } from '@/devices/validate';
import { DEFAULT_EXPORT, sanitizeExport, type ExportSettings } from '@/screenshots/export';
import type { ScreenshotMode } from '@/types/messages';
import { ZOOM_MAX, ZOOM_MIN, type UserAgentMode, type ZoomSetting } from '@/emulation/types';

export type ThemePref = 'system' | 'light' | 'dark';

export interface Preferences {
  version: 2;
  theme: ThemePref;
  favorites: string[];
  recents: string[];
  customDevices: DeviceProfile[];
  lastDeviceId: string;
  touch: boolean;
  userAgentMode: UserAgentMode;
  zoom: ZoomSetting;
  /** Explicit opt-in: reload the page automatically when the user agent class changes. Off by default. */
  autoReload: boolean;
  /**
   * Opt-in (off by default since 0.3.0): keep the browser window fitted to the emulated page and centered on the
   * screen (restored on Stop). Never exits fullscreen.
   */
  autoFitWindow: boolean;
  /** User dismissed the one-time debugger explanation. */
  debuggerNoteDismissed: boolean;
  webflowDiagnostics: boolean;
  maxIssues: number;
  /** Screenshot export settings (resolution, format, quality). */
  screenshot: ExportSettings;
  captureMode: ScreenshotMode;
  /** The short first-run introduction was dismissed (reachable again from Help). */
  onboardingSeen: boolean;
}

export const DEFAULT_PREFS: Preferences = {
  version: 2,
  theme: 'system',
  favorites: [],
  recents: [],
  customDevices: [],
  lastDeviceId: DEFAULT_DEVICE_ID,
  touch: true,
  userAgentMode: 'mobile',
  zoom: 'fit',
  autoReload: false,
  autoFitWindow: false,
  debuggerNoteDismissed: false,
  webflowDiagnostics: true,
  maxIssues: 60,
  screenshot: DEFAULT_EXPORT,
  captureMode: 'current',
  onboardingSeen: false,
};

export const PREFS_KEY = 'foldlab:prefs';
export const MAX_RECENTS = 6;
export const MAX_CUSTOM = 20;

const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** Defensive parse: never trust stored data. Unknown/invalid fields fall back to defaults. */
export function sanitizePreferences(raw: unknown): Preferences {
  const p: Preferences = structuredClone(DEFAULT_PREFS);
  if (!raw || typeof raw !== 'object') return p;
  const r = raw as Record<string, unknown>;
  if (r.theme === 'system' || r.theme === 'light' || r.theme === 'dark') p.theme = r.theme;
  if (isStrArr(r.favorites)) p.favorites = [...new Set(r.favorites)].slice(0, 100);
  if (isStrArr(r.recents)) p.recents = [...new Set(r.recents)].slice(0, MAX_RECENTS);
  if (Array.isArray(r.customDevices)) {
    p.customDevices = (r.customDevices as DeviceProfile[])
      .filter((d) => d && typeof d === 'object' && d.custom === true && validateDeviceProfile(d).length === 0)
      .slice(0, MAX_CUSTOM);
  }
  if (typeof r.lastDeviceId === 'string') p.lastDeviceId = r.lastDeviceId;
  if (typeof r.touch === 'boolean') p.touch = r.touch;
  if (r.userAgentMode === 'mobile' || r.userAgentMode === 'desktop') p.userAgentMode = r.userAgentMode;
  // Migration from 0.1.x: `fitToTab` (boolean) became `zoom` ('fit' | number).
  if (typeof r.zoom === 'number' && r.zoom >= ZOOM_MIN && r.zoom <= ZOOM_MAX) p.zoom = r.zoom;
  else if (r.zoom === 'fit') p.zoom = 'fit';
  else if (r.fitToTab === false) p.zoom = 1;
  if (typeof r.autoReload === 'boolean') p.autoReload = r.autoReload;
  // 0.1/0.2 stored `true` as an unchosen default. Only an explicit choice made in 0.3+ (version 2) is honoured.
  if (r.version === 2 && typeof r.autoFitWindow === 'boolean') p.autoFitWindow = r.autoFitWindow;
  if (typeof r.debuggerNoteDismissed === 'boolean') p.debuggerNoteDismissed = r.debuggerNoteDismissed;
  if (typeof r.webflowDiagnostics === 'boolean') p.webflowDiagnostics = r.webflowDiagnostics;
  if (typeof r.maxIssues === 'number' && r.maxIssues >= 10 && r.maxIssues <= 200)
    p.maxIssues = Math.floor(r.maxIssues);
  p.screenshot = sanitizeExport(r.screenshot);
  if (['current', 'folded', 'unfolded', 'full-page', 'both'].includes(r.captureMode as string))
    p.captureMode = r.captureMode as ScreenshotMode;
  if (typeof r.onboardingSeen === 'boolean') p.onboardingSeen = r.onboardingSeen;
  return p;
}

export async function loadPreferences(): Promise<Preferences> {
  const res = await chrome.storage.local.get(PREFS_KEY);
  return sanitizePreferences(res[PREFS_KEY]);
}

export async function savePreferences(p: Preferences): Promise<void> {
  await chrome.storage.local.set({ [PREFS_KEY]: p });
}

/** Pure helpers (unit tested). */
export const toggleFavorite = (favs: string[], id: string): string[] =>
  favs.includes(id) ? favs.filter((f) => f !== id) : [...favs, id];
export const pushRecent = (recents: string[], id: string): string[] =>
  [id, ...recents.filter((r) => r !== id)].slice(0, MAX_RECENTS);
