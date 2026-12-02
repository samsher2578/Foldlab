import { useMemo, useState } from 'react';
import { auditToJson, auditToMarkdown } from '@/audit/report';
import { diffAudits, type AuditDiff } from '@/audit/summary';
import type { AuditIssue, AuditResult, Severity } from '@/audit/types';
import { Badge, download } from './ui';

export interface AuditCompare {
  unfolded: AuditResult;
  folded: AuditResult;
  diff: AuditDiff;
}

export function buildCompare(unfolded: AuditResult, folded: AuditResult): AuditCompare {
  return { unfolded, folded, diff: diffAudits(unfolded, folded) };
}

function IssueCard({
  i,
  highlighted,
  onToggle,
}: {
  i: AuditIssue;
  highlighted: boolean;
  onToggle: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const copySelector = async () => {
    try {
      await navigator.clipboard.writeText(i.selector);
      setCopyError(null);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (e) {
      console.error('[foldlab] copy selector failed', e);
      setCopyError('Could not copy to the clipboard.');
    }
  };
  return (
    <li className="issue" data-testid="audit-issue" data-kind={i.kind} data-severity={i.severity}>
      <div className="row">
        <Badge kind={i.severity}>{i.severity}</Badge>
        <Badge
          title={
            i.confidence === 'measured'
              ? 'A measured geometry / computed style fact'
              : 'A heuristic: this MAY be a problem'
          }
        >
          {i.confidence}
        </Badge>
        <h4 className="grow">{i.title}</h4>
      </div>
      <div className="small">{i.description}</div>
      <div className="mono break muted">{i.selector}</div>
      <div className="small muted break">
        {Object.entries(i.measurements)
          .map(([k, v]) => `${k}: ${v}`)
          .join(' · ')}
      </div>
      <div className="small">
        <strong>Fix:</strong> {i.suggestion}
      </div>
      <div className="row">
        <button type="button" className="btn" aria-pressed={highlighted} onClick={onToggle}>
          {highlighted ? 'Remove highlight' : 'Highlight element'}
        </button>
        <button type="button" className="btn" onClick={copySelector} data-testid="audit-copy-selector">
          {copied ? 'Copied' : 'Copy selector'}
        </button>
      </div>
      {copyError && <div className="small warn-text">{copyError}</div>}
    </li>
  );
}

interface Props {
  running: boolean;
  busy: boolean;
  result: AuditResult | null;
  compare: AuditCompare | null;
  highlighted: Set<number>;
  canCompare: boolean;
  onRun: () => void;
  onCompare: () => void;
  onToggleHighlight: (i: AuditIssue) => void;
  onHighlightAll: (issues: AuditIssue[]) => void;
  onClearHighlights: () => void;
}

export function AuditPanel({
  running,
  busy,
  result,
  compare,
  highlighted,
  canCompare,
  onRun,
  onCompare,
  onToggleHighlight,
  onHighlightAll,
  onClearHighlights,
}: Props) {
  const [filter, setFilter] = useState<Severity | 'all'>('all');
  const shown = useMemo(
    () => (result ? result.issues.filter((i) => filter === 'all' || i.severity === filter) : []),
    [result, filter],
  );

  return (
    <div
      className="stack"
      style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
      data-testid="audit-panel"
    >
      <div className="row">
        <button
          type="button"
          className="btn primary"
          disabled={!running || busy}
          onClick={onRun}
          data-testid="audit-run"
          title={running ? 'Audit the current simulated layout' : 'Start the simulation first'}
        >
          Run audit
        </button>
        <button
          type="button"
          className="btn"
          disabled={!running || busy || !canCompare}
          onClick={onCompare}
          data-testid="audit-compare"
          title={
            canCompare
              ? 'Audit unfolded and folded states and show differences'
              : 'This device has no folded state'
          }
        >
          Compare folded / unfolded
        </button>
      </div>
      {!running && (
        <div className="muted small">Start the simulation to audit the layout in the real tab.</div>
      )}
      {result && (
        <>
          <div className="row" data-testid="audit-summary">
            <Badge kind="error">
              {result.summary.error} {result.summary.error === 1 ? 'error' : 'errors'}
            </Badge>
            <Badge kind="warning">
              {result.summary.warning} {result.summary.warning === 1 ? 'warning' : 'warnings'}
            </Badge>
            <Badge kind="info">{result.summary.info} info</Badge>
            <span className="muted small">
              {result.summary.measured} measured · {result.summary.heuristic} heuristic
            </span>
          </div>
          {result.context && (
            <div className="muted small">
              Audited {result.context.deviceName} (simulated) — {result.context.fold},{' '}
              {result.context.orientation}, {result.context.viewport.width}×{result.context.viewport.height}
              {result.truncated ? ' · results truncated' : ''}
            </div>
          )}
          {result.webflow?.detected && (
            <div className="banner info" data-testid="webflow-info">
              <div className="grow">
                <strong>Webflow site detected</strong> ({result.webflow.signals.join(', ')}). Breakpoint at
                this width: {result.webflow.breakpoint}.
                <div className="small">{result.webflow.notes.join(' ')}</div>
              </div>
            </div>
          )}
          <div className="row">
            <label className="small muted" htmlFor="sev-filter">
              Show
            </label>
            <select
              id="sev-filter"
              value={filter}
              onChange={(e) => setFilter(e.target.value as Severity | 'all')}
            >
              <option value="all">All severities</option>
              <option value="error">Errors</option>
              <option value="warning">Warnings</option>
              <option value="info">Info</option>
            </select>
            <button
              type="button"
              className="btn"
              onClick={() => onHighlightAll(shown)}
              disabled={!shown.length}
            >
              Highlight shown
            </button>
            <button type="button" className="btn" onClick={onClearHighlights} disabled={!highlighted.size}>
              Clear highlights
            </button>
          </div>
          {shown.length === 0 ? (
            <div className="empty" data-testid="audit-empty">
              {result.issues.length === 0
                ? 'No issues found by the enabled checks. This does not prove the layout is correct.'
                : 'No issues at this severity.'}
            </div>
          ) : (
            <ul className="issue-list" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {shown.map((i) => (
                <IssueCard
                  key={i.id}
                  i={i}
                  highlighted={highlighted.has(i.id)}
                  onToggle={() => onToggleHighlight(i)}
                />
              ))}
            </ul>
          )}
          <div className="row">
            <button
              type="button"
              className="btn"
              data-testid="audit-download-md"
              onClick={() =>
                download(
                  `foldlab-audit-${result.takenAt}.md`,
                  auditToMarkdown(
                    result,
                    compare ? { a: 'unfolded', b: 'folded', value: compare.diff } : undefined,
                  ),
                  'text/markdown',
                )
              }
            >
              Download report (.md)
            </button>
            <button
              type="button"
              className="btn"
              data-testid="audit-download-json"
              onClick={() =>
                download(
                  `foldlab-audit-${result.takenAt}.json`,
                  auditToJson(result, compare?.diff),
                  'application/json',
                )
              }
            >
              Download (.json)
            </button>
          </div>
        </>
      )}
      {compare && (
        <div
          className="stack"
          style={{ display: 'flex', flexDirection: 'column', gap: 4 }}
          data-testid="audit-compare-result"
        >
          <strong>Unfolded vs folded</strong>
          <div className="small">
            Unfolded: {compare.unfolded.summary.total} findings · Folded: {compare.folded.summary.total}{' '}
            findings
          </div>
          <div className="small">
            Only when unfolded: {compare.diff.onlyInA.length} · Only when folded:{' '}
            {compare.diff.onlyInB.length} · In both: {compare.diff.inBoth}
          </div>
          <div className="small muted">
            Document scrollWidth: {compare.diff.scrollWidthA} (unfolded) vs {compare.diff.scrollWidthB}{' '}
            (folded)
          </div>
          {[
            ...compare.diff.onlyInA.map((i) => ({ i, where: 'unfolded' })),
            ...compare.diff.onlyInB.map((i) => ({ i, where: 'folded' })),
          ]
            .slice(0, 8)
            .map(({ i, where }) => (
              <div key={`${where}-${i.id}`} className="small break">
                <Badge kind={i.severity}>{where} only</Badge> {i.title} —{' '}
                <span className="mono">{i.selector}</span>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
