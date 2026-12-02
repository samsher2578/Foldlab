/* eslint-disable no-control-regex -- stripping control characters from page-derived text is the point of these regexes */
import type { AuditDiff } from './summary';
import type { AuditIssue, AuditResult } from './types';

const sevOrder = { error: 0, warning: 1, info: 2 } as const;

/** Neutralise Markdown/HTML syntax and line breaks in PAGE-DERIVED text (titles, selectors, snippets). */
const esc = (s: string) =>
  String(s)
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ')
    .replace(/[\\`*_[\]<>|#!()~]/g, (c) => `\\${c}`)
    .slice(0, 300);
const code = (s: string) =>
  '`' +
  String(s)
    .replace(/[`\u0000-\u001f\u007f\u2028\u2029]/g, ' ')
    .slice(0, 300) +
  '`';

function issueMd(i: AuditIssue, n: number): string {
  const m = Object.entries(i.measurements)
    .map(([k, v]) => `${k}=${v}`)
    .join(', ');
  return [
    `### ${n}. [${i.severity.toUpperCase()}] ${i.title} (${i.confidence === 'measured' ? 'measured' : 'heuristic'})`,
    '',
    i.description,
    '',
    `- Element: ${code(i.selector)}${i.textSnippet ? ` - "${esc(i.textSnippet)}"` : ''}`,
    `- Measurements: ${m || 'n/a'}`,
    `- Suggested fix: ${i.suggestion}`,
    '',
  ].join('\n');
}

/** Markdown report. Everything is labelled as SIMULATED; no remote content is embedded. */
export function auditToMarkdown(r: AuditResult, diff?: { a: string; b: string; value: AuditDiff }): string {
  const c = r.context;
  const sorted = [...r.issues].sort((a, b) => sevOrder[a.severity] - sevOrder[b.severity]);
  const lines: string[] = [
    '# Foldlab layout audit',
    '',
    '> Generated locally by Foldlab. Device values are SIMULATED by Chrome emulation, not measured on real hardware.',
    '',
    `- Page: ${esc(r.url)}`,
    `- Title: ${esc(r.title)}`,
    `- Date: ${new Date(r.takenAt).toISOString()}`,
    c ? `- Simulated device: ${c.deviceName}` : '',
    c
      ? `- State: ${c.fold}, ${c.orientation}, viewport ${c.viewport.width}x${c.viewport.height} @${c.viewport.dpr}x`
      : '',
    c?.hinge
      ? `- Hinge/fold region (CSS px): x=${c.hinge.x}, y=${c.hinge.y}, ${c.hinge.width}x${c.hinge.height}`
      : '- Hinge/fold region: none in this state',
    `- Document: scrollWidth ${r.metrics.scrollWidth}, clientWidth ${r.metrics.clientWidth}, scrollHeight ${r.metrics.scrollHeight}`,
    '',
    `## Summary`,
    '',
    `${r.summary.total} findings: ${r.summary.error} errors, ${r.summary.warning} warnings, ${r.summary.info} info. ` +
      `${r.summary.measured} measured, ${r.summary.heuristic} heuristic.${r.truncated ? ' (Results truncated.)' : ''}`,
    '',
    '"Measured" findings are geometry or computed-style facts. "Heuristic" findings are patterns that may or may not be a real problem.',
    '',
  ].filter((l) => l !== '');
  if (r.webflow) {
    lines.push(
      '',
      '## Webflow diagnostics',
      '',
      `- Detected: ${r.webflow.detected ? 'yes' : 'no'}${r.webflow.signals.length ? ` (${esc(r.webflow.signals.join(', '))})` : ''}`,
      `- Breakpoint at this width: ${r.webflow.breakpoint}`,
    );
    for (const n of r.webflow.notes) lines.push(`- ${n}`);
  }
  if (diff) {
    lines.push(
      '',
      `## State comparison: ${diff.a} vs ${diff.b}`,
      '',
      `- Only in ${diff.a}: ${diff.value.onlyInA.length}`,
      `- Only in ${diff.b}: ${diff.value.onlyInB.length}`,
      `- In both: ${diff.value.inBoth}`,
      `- scrollWidth: ${diff.value.scrollWidthA} vs ${diff.value.scrollWidthB}`,
    );
  }
  lines.push('', '## Findings', '');
  if (!sorted.length)
    lines.push('No issues detected by the enabled checks. This does not prove the layout is correct.');
  sorted.forEach((i, idx) => lines.push(issueMd(i, idx + 1)));
  return lines.join('\n');
}

export function auditToJson(r: AuditResult, diff?: AuditDiff): string {
  return JSON.stringify(
    { generator: 'Foldlab', simulated: true, result: r, ...(diff ? { stateDiff: diff } : {}) },
    null,
    2,
  );
}
