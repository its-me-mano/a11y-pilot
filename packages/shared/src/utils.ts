import type { AuditIssue, AuditSummary, DiffLine } from './schemas.js';

const IMPACT_WEIGHTS = {
  critical: 20,
  serious: 12,
  moderate: 6,
  minor: 2,
} as const;

export function buildAuditSummary(issues: readonly Pick<AuditIssue, 'impact'>[]): AuditSummary {
  const summary: AuditSummary = {
    critical: 0,
    serious: 0,
    moderate: 0,
    minor: 0,
    total: issues.length,
  };

  for (const issue of issues) {
    summary[issue.impact] += 1;
  }

  return summary;
}

export function calculateAuditScore(summary: AuditSummary): number {
  const penalty =
    summary.critical * IMPACT_WEIGHTS.critical +
    summary.serious * IMPACT_WEIGHTS.serious +
    summary.moderate * IMPACT_WEIGHTS.moderate +
    summary.minor * IMPACT_WEIGHTS.minor;

  return Math.max(0, Math.min(100, Math.round(100 - penalty)));
}

const WCAG_LEVEL_LABELS: Record<string, string> = {
  wcag2a: 'WCAG 2.0 A',
  wcag2aa: 'WCAG 2.0 AA',
  wcag2aaa: 'WCAG 2.0 AAA',
  wcag21a: 'WCAG 2.1 A',
  wcag21aa: 'WCAG 2.1 AA',
  wcag22aa: 'WCAG 2.2 AA',
};

export function formatWcagTags(tags: readonly string[]): string[] {
  const criteria: string[] = [];
  const levels: string[] = [];

  for (const tag of tags) {
    const normalized = tag.toLowerCase();
    if (WCAG_LEVEL_LABELS[normalized]) {
      levels.push(WCAG_LEVEL_LABELS[normalized]);
      continue;
    }

    const scMatch = /^wcag(\d)(\d)(\d+)$/.exec(normalized);
    if (scMatch) {
      criteria.push(`SC ${scMatch[1]}.${scMatch[2]}.${scMatch[3]}`);
    }
  }

  if (levels.length === 0 && criteria.length === 0) {
    return tags.includes('best-practice') ? ['Best Practice'] : ['WCAG 2.x'];
  }

  if (levels.length > 0 && criteria.length > 0) {
    return criteria.map((sc) => `${levels[0]} · ${sc}`);
  }

  return [...levels, ...criteria];
}

/**
 * Computes a deterministic line-by-line diff using Longest Common Subsequence (LCS).
 * For very large files (> 400 lines), falls back to a linear prefix/suffix diff to stay fast.
 */
export function computeLineDiff(original: string, fixed: string): DiffLine[] {
  const oldLines = original.replace(/\r\n/g, '\n').split('\n');
  const newLines = fixed.replace(/\r\n/g, '\n').split('\n');

  if (oldLines.length === 1 && oldLines[0] === '' && newLines.length === 1 && newLines[0] === '') {
    return [];
  }

  if (oldLines.length * newLines.length > 160_000) {
    return computeLinearDiff(oldLines, newLines);
  }

  const m = oldLines.length;
  const n = newLines.length;
  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));

  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      if (oldLines[i] === newLines[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;

  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      result.push({
        type: 'unchanged',
        content: oldLines[i],
        oldLineNumber: i + 1,
        newLineNumber: j + 1,
      });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({
        type: 'removed',
        content: oldLines[i],
        oldLineNumber: i + 1,
        newLineNumber: null,
      });
      i += 1;
    } else {
      result.push({
        type: 'added',
        content: newLines[j],
        oldLineNumber: null,
        newLineNumber: j + 1,
      });
      j += 1;
    }
  }

  while (i < m) {
    result.push({
      type: 'removed',
      content: oldLines[i],
      oldLineNumber: i + 1,
      newLineNumber: null,
    });
    i += 1;
  }

  while (j < n) {
    result.push({
      type: 'added',
      content: newLines[j],
      oldLineNumber: null,
      newLineNumber: j + 1,
    });
    j += 1;
  }

  return result;
}

function computeLinearDiff(oldLines: string[], newLines: string[]): DiffLine[] {
  let prefix = 0;
  while (
    prefix < oldLines.length &&
    prefix < newLines.length &&
    oldLines[prefix] === newLines[prefix]
  ) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const result: DiffLine[] = [];
  for (let idx = 0; idx < prefix; idx += 1) {
    result.push({
      type: 'unchanged',
      content: oldLines[idx],
      oldLineNumber: idx + 1,
      newLineNumber: idx + 1,
    });
  }

  for (let idx = prefix; idx < oldLines.length - suffix; idx += 1) {
    result.push({
      type: 'removed',
      content: oldLines[idx],
      oldLineNumber: idx + 1,
      newLineNumber: null,
    });
  }

  for (let idx = prefix; idx < newLines.length - suffix; idx += 1) {
    result.push({
      type: 'added',
      content: newLines[idx],
      oldLineNumber: null,
      newLineNumber: idx + 1,
    });
  }

  for (let offset = 0; offset < suffix; offset += 1) {
    const oldIdx = oldLines.length - suffix + offset;
    const newIdx = newLines.length - suffix + offset;
    result.push({
      type: 'unchanged',
      content: oldLines[oldIdx],
      oldLineNumber: oldIdx + 1,
      newLineNumber: newIdx + 1,
    });
  }

  return result;
}
