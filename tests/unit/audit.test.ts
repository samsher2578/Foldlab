import { describe, expect, it } from 'vitest';
import { auditToJson, auditToMarkdown } from '@/audit/report';
import { diffAudits, summarize } from '@/audit/summary';
import type { AuditIssue, AuditResult } from '@/audit/types';
import { pngSize, screenshotFilename } from '@/screenshots/capture';

const issue = (id: number, o: Partial<AuditIssue> = {}): AuditIssue => ({
  id,
  kind: 'element-outside-viewport',
  severity: 'error',
  confidence: 'measured',
  title: 'T',
  description: 'D',
  selector: `#e${id}`,
  tag: 'div',
  textSnippet: 'hi | there',
  rect: { x: 0, y: 0, width: 1, height: 1 },
  measurements: { a: 1 },
  suggestion: 'fix',
  ...o,
});
const result = (issues: AuditIssue[]): AuditResult => ({
  url: 'https://x.test/',
  title: 'X | Y',
  takenAt: 0,
  issues,
  summary: summarize(issues),
  webflow: null,
  truncated: false,
  metrics: {
    scrollWidth: 800,
    clientWidth: 400,
    scrollHeight: 900,
    innerWidth: 400,
    innerHeight: 800,
    devicePixelRatio: 2,
    segments: 1,
  },
  context: {
    deviceName: 'Samsung Galaxy Z Fold5',
    fold: 'unfolded',
    orientation: 'portrait',
    viewport: { width: 690, height: 829, dpr: 2.625 },
    hinge: null,
    simulated: true,
  },
});

describe('audit calculations', () => {
  it('summarises severity and confidence counts', () => {
    const s = summarize([
      issue(0),
      issue(1, { severity: 'warning', confidence: 'heuristic' }),
      issue(2, { severity: 'info', confidence: 'heuristic' }),
    ]);
    expect(s).toEqual({ error: 1, warning: 1, info: 1, measured: 1, heuristic: 2, total: 3 });
  });
  it('diffs two states by kind + selector', () => {
    const a = result([issue(0), issue(1)]);
    const b = result([issue(5, { selector: '#e1' }), issue(6, { selector: '#new' })]);
    const d = diffAudits(a, b);
    expect(d.onlyInA.map((i) => i.selector)).toEqual(['#e0']);
    expect(d.onlyInB.map((i) => i.selector)).toEqual(['#new']);
    expect(d.inBoth).toBe(1);
  });
  it('neutralises Markdown/HTML injection from page-controlled strings', () => {
    const evil = issue(0, {
      selector: 'a`b\r# Injected',
      textSnippet: '[click](https://evil.test) <img src=x onerror=1>',
      title: 'T',
    });
    const r = result([evil]);
    r.title = 'x\r# Injected\r[l](https://evil.test)';
    const md = auditToMarkdown(r);
    expect(md).not.toMatch(/^# Injected/m);
    expect(md).not.toContain('[click](');
    expect(md).not.toMatch(/(^|[^\\])<img/); // only the escaped form may appear
    expect(md).not.toContain('\r');
    expect(md).toContain('\\[click\\]');
  });
  it('reports are labelled simulated, sorted by severity and escape table-breaking characters', () => {
    const md = auditToMarkdown(
      result([issue(0, { severity: 'info', title: 'Low' }), issue(1, { severity: 'error', title: 'High' })]),
    );
    expect(md).toContain('SIMULATED');
    expect(md.indexOf('High')).toBeLessThan(md.indexOf('Low'));
    expect(md).toContain('measured');
    expect(md).toContain('hi \\| there');
    const json = JSON.parse(auditToJson(result([issue(0)])));
    expect(json.simulated).toBe(true);
    expect(json.result.issues).toHaveLength(1);
    expect(auditToMarkdown(result([]))).toContain('does not prove');
  });
});

describe('screenshots', () => {
  it('reads PNG dimensions from the IHDR header', () => {
    // 3 x 5 px PNG header
    const bytes = Uint8Array.from([
      137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 3, 0, 0, 0, 5, 8, 6, 0, 0, 0,
    ]);
    expect(pngSize(btoa(String.fromCharCode(...bytes)))).toEqual({ width: 3, height: 5 });
    expect(pngSize('AAAA')).toBeNull();
  });
  it('builds safe file names', () => {
    expect(
      screenshotFilename(
        {
          deviceName: 'Samsung Galaxy Z Fold5',
          fold: 'half-folded',
          orientation: 'portrait',
          capturedAt: 0,
          fullPage: false,
        },
        'png',
        690,
        829,
      ),
    ).toBe('foldlab-samsung-galaxy-z-fold5-half-folded-portrait-690x829-1970-01-01T00-00-00.png');
  });
});
