import type { DeviceProfile } from '@/devices/types';
import type { EmulationEngine } from '@/emulation/engine';
import type { SessionRecord } from '@/emulation/types';
import type { ScreenshotResult } from '@/types/messages';

/** Read pixel dimensions from a PNG's IHDR chunk (no image decoding needed). */
export function pngSize(base64: string): { width: number; height: number } | null {
  try {
    const bin = atob(base64.slice(0, 48));
    if (bin.charCodeAt(1) !== 0x50 || bin.charCodeAt(2) !== 0x4e || bin.charCodeAt(3) !== 0x47) return null;
    const u32 = (o: number) =>
      ((bin.charCodeAt(o) << 24) |
        (bin.charCodeAt(o + 1) << 16) |
        (bin.charCodeAt(o + 2) << 8) |
        bin.charCodeAt(o + 3)) >>>
      0;
    return { width: u32(16), height: u32(20) };
  } catch {
    return null;
  }
}

/** Capture the emulated viewport as a PNG at device resolution. Screenshot stays local (data URL). */
export async function captureViewport(
  engine: EmulationEngine,
  rec: SessionRecord,
  profile: DeviceProfile,
): Promise<ScreenshotResult> {
  const r = rec.resolved;
  if (!r) throw new Error('No resolved emulation for this session.');
  const res = await engine.send<{ data: string }>(rec.tabId, 'Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false,
    clip: { x: 0, y: 0, width: r.width, height: r.height, scale: 1 },
  });
  const size = pngSize(res.data) ?? {
    width: Math.round(r.width * r.dpr),
    height: Math.round(r.height * r.dpr),
  };
  return {
    dataUrl: `data:image/png;base64,${res.data}`,
    width: size.width,
    height: size.height,
    label: `${profile.manufacturer} ${profile.model} - ${r.fold} - ${r.orientation} (simulated)`,
    capturedAt: Date.now(),
    fold: r.fold,
    orientation: r.orientation,
    deviceName: `${profile.manufacturer} ${profile.model}`,
    viewport: { width: r.width, height: r.height, dpr: r.dpr },
  };
}

export function screenshotFilename(
  s: Pick<ScreenshotResult, 'deviceName' | 'fold' | 'orientation' | 'capturedAt'>,
): string {
  const slug = s.deviceName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const stamp = new Date(s.capturedAt).toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `foldlab-${slug}-${s.fold}-${s.orientation}-${stamp}.png`;
}
