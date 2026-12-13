import { describe, expect, it } from 'vitest';
import {
  buildAuditSummary,
  calculateAuditScore,
  computeLineDiff,
  CreateAuditRequestSchema,
  formatWcagTags,
} from './index.js';

describe('@a11y-pilot/shared utilities and schemas', () => {
  it('validates valid HTML, JSX, and URL audit requests', () => {
    expect(
      CreateAuditRequestSchema.safeParse({ sourceType: 'html', input: '<img src="a.png" />' })
        .success,
    ).toBe(true);
    expect(
      CreateAuditRequestSchema.safeParse({
        sourceType: 'jsx',
        input: 'export default () => <button />',
        label: 'IconButton',
      }).success,
    ).toBe(true);
    expect(
      CreateAuditRequestSchema.safeParse({ sourceType: 'url', input: 'https://example.com' })
        .success,
    ).toBe(true);
  });

  it('rejects non-http(s) URLs and empty input', () => {
    expect(
      CreateAuditRequestSchema.safeParse({ sourceType: 'url', input: 'ftp://example.com' }).success,
    ).toBe(false);
    expect(
      CreateAuditRequestSchema.safeParse({ sourceType: 'url', input: 'javascript:alert(1)' })
        .success,
    ).toBe(false);
    expect(CreateAuditRequestSchema.safeParse({ sourceType: 'html', input: '   ' }).success).toBe(
      false,
    );
  });

  it('builds impact summaries and calculates clamped 0-100 scores', () => {
    const empty = buildAuditSummary([]);
    expect(empty).toEqual({ critical: 0, serious: 0, moderate: 0, minor: 0, total: 0 });
    expect(calculateAuditScore(empty)).toBe(100);

    const mixed = buildAuditSummary([
      { impact: 'critical' },
      { impact: 'serious' },
      { impact: 'moderate' },
      { impact: 'minor' },
    ]);
    expect(mixed).toEqual({ critical: 1, serious: 1, moderate: 1, minor: 1, total: 4 });
    expect(calculateAuditScore(mixed)).toBe(60);

    const severe = buildAuditSummary(Array.from({ length: 10 }, () => ({ impact: 'critical' })));
    expect(calculateAuditScore(severe)).toBe(0);
  });

  it('formats axe WCAG tags into human-readable criteria', () => {
    expect(formatWcagTags(['wcag2a', 'wcag111'])).toEqual(['WCAG 2.0 A · SC 1.1.1']);
    expect(formatWcagTags(['wcag2aa', 'wcag143'])).toEqual(['WCAG 2.0 AA · SC 1.4.3']);
    expect(formatWcagTags(['best-practice'])).toEqual(['Best Practice']);
  });

  it('computes accurate line diffs for modified, added, and removed lines', () => {
    const original = '<html>\n  <body>\n    <img src="cat.png">\n  </body>\n</html>';
    const fixed =
      '<html lang="en">\n  <body>\n    <img src="cat.png" alt="Cat">\n  </body>\n</html>';
    const diff = computeLineDiff(original, fixed);

    expect(diff.filter((d) => d.type === 'removed')).toHaveLength(2);
    expect(diff.filter((d) => d.type === 'added')).toHaveLength(2);
    expect(diff.filter((d) => d.type === 'unchanged')).toHaveLength(3);
  });

  it('returns empty diff for identical empty strings', () => {
    expect(computeLineDiff('', '')).toEqual([]);
  });
});
