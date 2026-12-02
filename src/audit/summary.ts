import type { AuditIssue, AuditResult, AuditSummary } from './types';

export function summarize(issues: AuditIssue[]): AuditSummary {
  const s: AuditSummary = { error: 0, warning: 0, info: 0, measured: 0, heuristic: 0, total: issues.length };
  for (const i of issues) {
    s[i.severity]++;
    s[i.confidence]++;
  }
  return s;
}

const key = (i: AuditIssue) => `${i.kind}|${i.selector}`;

export interface AuditDiff {
  onlyInA: AuditIssue[];
  onlyInB: AuditIssue[];
  inBoth: number;
  scrollWidthA: number;
  scrollWidthB: number;
}

/** Layout difference between two audits (e.g. unfolded vs folded). Issues are matched by kind + selector. */
export function diffAudits(a: AuditResult, b: AuditResult): AuditDiff {
  const ka = new Map(a.issues.map((i) => [key(i), i]));
  const kb = new Map(b.issues.map((i) => [key(i), i]));
  const onlyInA = a.issues.filter((i) => !kb.has(key(i)));
  const onlyInB = b.issues.filter((i) => !ka.has(key(i)));
  return {
    onlyInA,
    onlyInB,
    inBoth: a.issues.length - onlyInA.length,
    scrollWidthA: a.metrics.scrollWidth,
    scrollWidthB: b.metrics.scrollWidth,
  };
}
