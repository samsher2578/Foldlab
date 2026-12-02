import type { DeviceProfile } from '@/devices/types';
import type { EmulationEngine } from '@/emulation/engine';
import { FoldlabError } from '@/emulation/errors';
import { hingeRect } from '@/emulation/resolve';
import type { SessionRecord } from '@/emulation/types';
import { foldlabAudit, foldlabCleanup, foldlabHighlight, type InjectedAuditResult } from './injected';
import { summarize } from './summary';
import type { AuditOptions, AuditResult } from './types';

interface EvalResult<T> {
  result?: { value?: T };
  exceptionDetails?: { text?: string; exception?: { description?: string } };
}

async function evaluate<T>(
  engine: EmulationEngine,
  tabId: number,
  fn: (...a: never[]) => unknown,
  args: unknown[],
): Promise<T> {
  const expression = `(${fn.toString()})(${args.map((a) => JSON.stringify(a === undefined ? null : a)).join(',')})`;
  const res = await engine.send<EvalResult<T>>(tabId, 'Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: false,
    userGesture: false,
  });
  if (res.exceptionDetails) {
    const msg = res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? 'script error';
    throw new FoldlabError('unknown', `Audit script failed: ${msg}`);
  }
  if (res.result?.value === undefined)
    throw new FoldlabError('unknown', 'Audit returned no data (the page may be navigating).');
  return res.result.value;
}

export function auditOptionsFor(rec: SessionRecord, webflow: boolean, maxIssues: number): AuditOptions {
  const r = rec.resolved;
  const f = r?.displayFeature;
  return {
    viewport: { width: r?.width ?? 0, height: r?.height ?? 0 },
    hinge: r && f ? { rect: hingeRect(r, f), physicalGap: f.maskLength > 0 } : null,
    webflow,
    maxIssues,
  };
}

export async function runAudit(
  engine: EmulationEngine,
  rec: SessionRecord,
  profile: DeviceProfile,
  options: Pick<AuditOptions, 'webflow' | 'maxIssues'>,
): Promise<AuditResult> {
  const opts = auditOptionsFor(rec, options.webflow, options.maxIssues);
  const raw = await evaluate<InjectedAuditResult>(engine, rec.tabId, foldlabAudit as never, [opts]);
  const r = rec.resolved;
  return {
    ...raw,
    takenAt: Date.now(),
    summary: summarize(raw.issues),
    context: {
      deviceName: `${profile.manufacturer} ${profile.model}`.replace('Custom ', ''),
      fold: r?.fold ?? 'unfolded',
      orientation: r?.orientation ?? 'portrait',
      viewport: { width: r?.width ?? 0, height: r?.height ?? 0, dpr: r?.dpr ?? 1 },
      hinge: opts.hinge?.rect ?? null,
      simulated: true,
    },
  };
}

const COLORS = { error: '#dc2626', warning: '#d97706', info: '#2563eb' };

export async function highlightIssues(
  engine: EmulationEngine,
  tabId: number,
  items: { id: number; severity: string }[] | null,
): Promise<number> {
  const mapped = items ? items.map((i) => ({ id: i.id, sev: i.severity })) : null;
  return evaluate<number>(engine, tabId, foldlabHighlight as never, [mapped, COLORS]);
}

/** Remove highlight overlay + element references from the page. Best effort. */
export async function cleanupPage(engine: EmulationEngine, tabId: number): Promise<void> {
  await evaluate<boolean>(engine, tabId, foldlabCleanup as never, []).catch(() => undefined);
}
