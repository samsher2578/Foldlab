import { LIMITS, validateDeviceProfile } from '@/devices/validate';
import type { DeviceProfile } from '@/devices/types';
import type { SimulationConfig } from '@/emulation/types';
import type { ConfigPatch, Request, ScreenshotMode } from '@/types/messages';
import { isGeometry } from '@/emulation/geometry';
import { ZOOM_MAX, ZOOM_MIN } from '@/emulation/types';

const isTabId = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const FOLD = ['unfolded', 'half-folded', 'folded'];
const ORI = ['portrait', 'landscape'];
const UA = ['mobile', 'desktop'];

const validViewport = (v: unknown): v is { width: number; height: number } =>
  isObj(v) &&
  Number.isInteger(v.width) &&
  Number.isInteger(v.height) &&
  (v.width as number) >= LIMITS.minCss &&
  (v.width as number) <= LIMITS.maxCss &&
  (v.height as number) >= LIMITS.minCss &&
  (v.height as number) <= LIMITS.maxCss;

const validZoom = (v: unknown): v is 'fit' | number =>
  v === 'fit' || (typeof v === 'number' && v >= ZOOM_MIN && v <= ZOOM_MAX);

const validDpr = (v: unknown): v is number =>
  typeof v === 'number' && v >= LIMITS.minDpr && v <= LIMITS.maxDpr;

export function parseConfig(v: unknown): SimulationConfig | null {
  if (!isObj(v)) return null;
  if (typeof v.profileId !== 'string' || v.profileId.length > 80) return null;
  if (
    !FOLD.includes(v.fold as string) ||
    !ORI.includes(v.orientation as string) ||
    !UA.includes(v.userAgentMode as string)
  )
    return null;
  if (typeof v.touch !== 'boolean' || !validZoom(v.zoom)) return null;
  const cfg: SimulationConfig = {
    profileId: v.profileId,
    fold: v.fold as SimulationConfig['fold'],
    orientation: v.orientation as SimulationConfig['orientation'],
    userAgentMode: v.userAgentMode as SimulationConfig['userAgentMode'],
    touch: v.touch,
    zoom: v.zoom,
  };
  if (v.customViewport !== undefined) {
    if (!validViewport(v.customViewport)) return null;
    cfg.customViewport = { width: v.customViewport.width, height: v.customViewport.height };
  }
  if (v.customDpr !== undefined) {
    if (!validDpr(v.customDpr)) return null;
    cfg.customDpr = v.customDpr;
  }
  return cfg;
}

export function parsePatch(v: unknown): ConfigPatch | null {
  if (!isObj(v)) return null;
  const out: ConfigPatch = {};
  for (const [k, val] of Object.entries(v)) {
    switch (k) {
      case 'profileId':
        if (typeof val !== 'string' || val.length > 80) return null;
        out.profileId = val;
        break;
      case 'fold':
        if (!FOLD.includes(val as string)) return null;
        out.fold = val as ConfigPatch['fold'];
        break;
      case 'orientation':
        if (!ORI.includes(val as string)) return null;
        out.orientation = val as ConfigPatch['orientation'];
        break;
      case 'userAgentMode':
        if (!UA.includes(val as string)) return null;
        out.userAgentMode = val as ConfigPatch['userAgentMode'];
        break;
      case 'zoom':
        if (!validZoom(val)) return null;
        out.zoom = val;
        break;
      case 'touch':
        if (typeof val !== 'boolean') return null;
        out[k] = val;
        break;
      case 'customViewport':
        if (val !== null && !validViewport(val)) return null;
        out.customViewport =
          val === null
            ? null
            : { width: (val as { width: number }).width, height: (val as { height: number }).height };
        break;
      case 'customDpr':
        if (val !== null && !validDpr(val)) return null;
        out.customDpr = val as number | null;
        break;
      default:
        return null; // unknown keys are rejected
    }
  }
  return out;
}

function parseCustomProfile(v: unknown): DeviceProfile | undefined | null {
  if (v === undefined) return undefined;
  if (!isObj(v)) return null;
  const p = v as unknown as DeviceProfile;
  return validateDeviceProfile(p).length === 0 && p.custom === true ? p : null;
}

/** Strictly validate an untrusted message. Returns null if anything is off. */
export function parseRequest(msg: unknown): Request | null {
  if (!isObj(msg) || typeof msg.type !== 'string') return null;
  switch (msg.type) {
    case 'getTarget':
      return { type: 'getTarget' };
    case 'getSession':
    case 'stop':
      return isTabId(msg.tabId) ? { type: msg.type, tabId: msg.tabId } : null;
    case 'start': {
      const config = parseConfig(msg.config);
      const custom = parseCustomProfile(msg.customProfile);
      if (!isTabId(msg.tabId) || !config || custom === null) return null;
      if (msg.geometry !== undefined && !isGeometry(msg.geometry)) return null;
      return {
        type: 'start',
        tabId: msg.tabId,
        config,
        ...(custom ? { customProfile: custom } : {}),
        ...(msg.geometry ? { geometry: msg.geometry } : {}),
      };
    }
    case 'geometry':
    case 'remeasure':
      return isTabId(msg.tabId) && isGeometry(msg.geometry)
        ? { type: msg.type, tabId: msg.tabId, geometry: msg.geometry }
        : null;
    case 'restoreWindow':
      return isTabId(msg.tabId) ? { type: 'restoreWindow', tabId: msg.tabId } : null;
    case 'fitWindow': {
      const sc = msg.screen as
        { left?: unknown; top?: unknown; width?: unknown; height?: unknown } | undefined;
      const okScreen =
        !!sc &&
        Number.isInteger(sc.left) &&
        Number.isInteger(sc.top) &&
        Math.abs(sc.left as number) <= 100000 &&
        Math.abs(sc.top as number) <= 100000 &&
        Number.isInteger(sc.width) &&
        Number.isInteger(sc.height) &&
        (sc.width as number) >= 300 &&
        (sc.width as number) <= 20000 &&
        (sc.height as number) >= 300 &&
        (sc.height as number) <= 20000;
      if (!isTabId(msg.tabId) || !isGeometry(msg.geometry) || !okScreen) return null;
      return {
        type: 'fitWindow',
        tabId: msg.tabId,
        geometry: msg.geometry,
        screen: {
          left: sc!.left as number,
          top: sc!.top as number,
          width: sc!.width as number,
          height: sc!.height as number,
        },
      };
    }
    case 'update': {
      const patch = parsePatch(msg.patch);
      const custom = parseCustomProfile(msg.customProfile);
      if (!isTabId(msg.tabId) || !patch || custom === null) return null;
      return { type: 'update', tabId: msg.tabId, patch, ...(custom ? { customProfile: custom } : {}) };
    }
    case 'reload':
      return isTabId(msg.tabId)
        ? { type: 'reload', tabId: msg.tabId, bypassCache: msg.bypassCache === true }
        : null;
    case 'navigate':
      return isTabId(msg.tabId) && typeof msg.url === 'string' && msg.url.length <= 2048
        ? { type: 'navigate', tabId: msg.tabId, url: msg.url }
        : null;
    case 'screenshot':
      return isTabId(msg.tabId) &&
        ['current', 'folded', 'unfolded', 'full-page', 'both'].includes(msg.mode as string)
        ? { type: 'screenshot', tabId: msg.tabId, mode: msg.mode as ScreenshotMode }
        : null;
    case 'audit':
    case 'auditCompare': {
      const o = msg.options;
      if (
        !isTabId(msg.tabId) ||
        !isObj(o) ||
        typeof o.webflow !== 'boolean' ||
        !Number.isInteger(o.maxIssues)
      )
        return null;
      const maxIssues = Math.min(200, Math.max(10, o.maxIssues as number));
      return {
        type: msg.type,
        tabId: msg.tabId,
        options: { viewport: { width: 0, height: 0 }, hinge: null, webflow: o.webflow, maxIssues },
      };
    }
    case 'highlight': {
      if (!isTabId(msg.tabId)) return null;
      if (msg.items === null) return { type: 'highlight', tabId: msg.tabId, items: null };
      if (!Array.isArray(msg.items) || msg.items.length > 200) return null;
      const items: { id: number; severity: 'error' | 'warning' | 'info' }[] = [];
      for (const it of msg.items) {
        if (
          !isObj(it) ||
          !Number.isInteger(it.id) ||
          !['error', 'warning', 'info'].includes(it.severity as string)
        )
          return null;
        items.push({ id: it.id as number, severity: it.severity as 'error' | 'warning' | 'info' });
      }
      return { type: 'highlight', tabId: msg.tabId, items };
    }
    default:
      return null;
  }
}
