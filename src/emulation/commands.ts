import type { DeviceProfile } from '@/devices/types';
import type { ResolvedEmulation } from './types';

export interface CdpCommand {
  method: string;
  params?: Record<string, unknown>;
}

export interface BuildOptions {
  scale: number;
  /** Include displayFeature/devicePosture in setDeviceMetricsOverride (false after a capability failure). */
  includeFoldable: boolean;
}

/** Emulation.setDeviceMetricsOverride params for a resolved emulation. */
export function buildMetricsParams(r: ResolvedEmulation, opts: BuildOptions): Record<string, unknown> {
  const params: Record<string, unknown> = {
    width: r.width,
    height: r.height,
    deviceScaleFactor: r.dpr,
    mobile: r.mobile,
    scale: opts.scale,
    screenWidth: r.width,
    screenHeight: r.height,
    screenOrientation: r.screenOrientation,
  };
  if (opts.includeFoldable) {
    if (r.displayFeature) params.displayFeature = r.displayFeature;
    params.devicePosture = { type: r.posture };
  }
  return params;
}

const CHROME_BRAND_GREASE = { brand: 'Not.A/Brand', version: '24' };

/** Build the mobile UA string and client-hint metadata for a device, based on the real browser major version. */
export function buildMobileUserAgent(profile: DeviceProfile, originalUserAgent: string) {
  const major = /Chrome\/(\d+)/.exec(originalUserAgent)?.[1] ?? '120';
  const { androidVersion, modelToken } = profile.userAgent;
  if (profile.userAgent.kind === 'ios' || profile.userAgent.kind === 'ipad') {
    const ipad = profile.userAgent.kind === 'ipad';
    // Safari-style UA. Safari sends no UA client hints, so no metadata. The page is still rendered by Blink.
    const v = androidVersion.split('_')[0] ?? androidVersion;
    return {
      userAgent:
        `Mozilla/5.0 (${ipad ? 'iPad; CPU OS' : 'iPhone; CPU iPhone OS'} ${androidVersion} like Mac OS X) AppleWebKit/605.1.15 ` +
        `(KHTML, like Gecko) Version/${v}.0 Mobile/15E148 Safari/604.1`,
      platform: ipad ? 'iPad' : 'iPhone',
      userAgentMetadata: undefined,
    };
  }
  // Android tablets leave out the "Mobile" token.
  const tablet = profile.category === 'tablet';
  const userAgent =
    `Mozilla/5.0 (Linux; Android ${androidVersion}; ${modelToken}) AppleWebKit/537.36 ` +
    `(KHTML, like Gecko) Chrome/${major}.0.0.0 ${tablet ? '' : 'Mobile '}Safari/537.36`;
  return {
    userAgent,
    platform: 'Android',
    userAgentMetadata: {
      brands: [
        { brand: 'Chromium', version: major },
        { brand: 'Google Chrome', version: major },
        CHROME_BRAND_GREASE,
      ],
      fullVersionList: [
        { brand: 'Chromium', version: `${major}.0.0.0` },
        { brand: 'Google Chrome', version: `${major}.0.0.0` },
        { brand: CHROME_BRAND_GREASE.brand, version: '24.0.0.0' },
      ],
      platform: 'Android',
      platformVersion: androidVersion,
      architecture: '',
      model: modelToken,
      mobile: !tablet,
    },
  };
}

export const CLEAR_USER_AGENT: CdpCommand = {
  method: 'Emulation.setUserAgentOverride',
  params: { userAgent: '' },
};
