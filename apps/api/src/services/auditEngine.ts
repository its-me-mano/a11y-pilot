import axe from 'axe-core';
import { JSDOM } from 'jsdom';
import { formatWcagTags, type ImpactLevel } from '@a11y-pilot/shared';

export interface RawAuditIssue {
  ruleId: string;
  impact: ImpactLevel;
  wcagCriteria: string[];
  help: string;
  description: string;
  helpUrl: string;
  selector: string;
  htmlSnippet: string;
}

export interface AuditEngineResult {
  auditedHtml: string;
  issues: RawAuditIssue[];
}

const MAX_ISSUES = 100;

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

const NAMED_COLORS: Record<string, RgbColor> = {
  white: { r: 255, g: 255, b: 255 },
  black: { r: 0, g: 0, b: 0 },
  red: { r: 255, g: 0, b: 0 },
  green: { r: 0, g: 128, b: 0 },
  blue: { r: 0, g: 0, b: 255 },
  yellow: { r: 255, g: 255, b: 0 },
  gray: { r: 128, g: 128, b: 128 },
  grey: { r: 128, g: 128, b: 128 },
  lightgray: { r: 211, g: 211, b: 211 },
  lightgrey: { r: 211, g: 211, b: 211 },
  silver: { r: 192, g: 192, b: 192 },
  darkgray: { r: 169, g: 169, b: 169 },
  darkgrey: { r: 169, g: 169, b: 169 },
  orange: { r: 255, g: 165, b: 0 },
  cyan: { r: 0, g: 255, b: 255 },
  aqua: { r: 0, g: 255, b: 255 },
  lime: { r: 0, g: 255, b: 0 },
  pink: { r: 255, g: 192, b: 203 },
};

export function parseCssColor(raw: string | null | undefined): RgbColor | null {
  if (!raw) return null;
  const value = raw.trim().toLowerCase();
  if (!value || value === 'transparent' || value === 'inherit' || value === 'initial') {
    return null;
  }

  if (NAMED_COLORS[value]) {
    return NAMED_COLORS[value];
  }

  const hex3 = /^#([0-9a-f]{3})$/.exec(value);
  if (hex3) {
    const [r, g, b] = hex3[1].split('').map((ch) => parseInt(ch + ch, 16));
    return { r, g, b };
  }

  const hex6 = /^#([0-9a-f]{6})$/.exec(value);
  if (hex6) {
    return {
      r: parseInt(hex6[1].slice(0, 2), 16),
      g: parseInt(hex6[1].slice(2, 4), 16),
      b: parseInt(hex6[1].slice(4, 6), 16),
    };
  }

  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/.exec(value);
  if (rgbMatch) {
    return {
      r: Math.min(255, Number(rgbMatch[1])),
      g: Math.min(255, Number(rgbMatch[2])),
      b: Math.min(255, Number(rgbMatch[3])),
    };
  }

  return null;
}

function relativeLuminance({ r, g, b }: RgbColor): number {
  const toLinear = (channel: number): number => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function computeContrastRatio(fg: RgbColor, bg: RgbColor): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function resolveEffectiveBackground(el: Element): RgbColor {
  let current: Element | null = el;
  while (current) {
    const style = (current as HTMLElement).style;
    if (style) {
      const parsed = parseCssColor(style.backgroundColor || style.background);
      if (parsed) return parsed;
    }
    current = current.parentElement;
  }
  return { r: 255, g: 255, b: 255 };
}

function buildElementSelector(el: Element): string {
  if (el.id) return `#${el.id}`;
  const tag = el.tagName.toLowerCase();
  const className = typeof el.className === 'string' ? el.className.trim() : '';
  if (className) {
    const firstClass = className.split(/\s+/)[0];
    return `${tag}.${firstClass}`;
  }
  return tag;
}

/**
 * Lightweight deterministic contrast check for inline styles since jsdom cannot compute
 * real rendered canvas colors for axe-core's color-contrast rule.
 */
function detectInlineContrastIssues(doc: Document): RawAuditIssue[] {
  const issues: RawAuditIssue[] = [];
  const styledElements = doc.querySelectorAll('[style]');

  for (const el of Array.from(styledElements)) {
    const text = (el.textContent ?? '').trim();
    if (!text) continue;

    const htmlEl = el as HTMLElement;
    const fg = parseCssColor(htmlEl.style.color);
    if (!fg) continue;

    const bg = resolveEffectiveBackground(el);
    const ratio = computeContrastRatio(fg, bg);

    const fontSizePx = parseFloat(htmlEl.style.fontSize || '16') || 16;
    const fontWeight = htmlEl.style.fontWeight;
    const isBold = fontWeight === 'bold' || Number(fontWeight) >= 700;
    const isLargeText = fontSizePx >= 24 || (isBold && fontSizePx >= 18.66);
    const threshold = isLargeText ? 3.0 : 4.5;

    if (ratio < threshold) {
      issues.push({
        ruleId: 'color-contrast',
        impact: 'serious',
        wcagCriteria: ['WCAG 2.0 AA · SC 1.4.3'],
        help: 'Elements must meet minimum color contrast ratio thresholds',
        description: `Detected contrast ratio ${ratio.toFixed(2)}:1 (minimum ${threshold}:1 required for ${isLargeText ? 'large' : 'normal'} text).`,
        helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/color-contrast',
        selector: buildElementSelector(el),
        htmlSnippet: el.outerHTML.slice(0, 500),
      });
    }
  }

  return issues;
}

function normalizeImpact(impact: string | null | undefined): ImpactLevel {
  if (
    impact === 'critical' ||
    impact === 'serious' ||
    impact === 'moderate' ||
    impact === 'minor'
  ) {
    return impact;
  }
  return 'moderate';
}

export function prepareHtmlDocument(
  rawHtml: string,
  isFullDocumentHint: boolean,
): {
  documentHtml: string;
  isFragment: boolean;
} {
  const trimmed = rawHtml.trim();
  const hasHtmlTag = /<html[\s>]/i.test(trimmed) || isFullDocumentHint;

  if (hasHtmlTag) {
    return { documentHtml: trimmed, isFragment: false };
  }

  // Wrap partial HTML snippets and rendered React components in a valid shell so
  // page-level rules (html-has-lang, document-title, landmark-one-main) do not create noise.
  const wrapped = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Component Preview</title>
  </head>
  <body>
    <main>${trimmed}</main>
  </body>
</html>`;

  return { documentHtml: wrapped, isFragment: true };
}

interface AxeNodeResult {
  html: string;
  target: Array<string | string[]>;
}

interface AxeViolationResult {
  id: string;
  impact?: string | null;
  tags: string[];
  help: string;
  description: string;
  helpUrl: string;
  nodes: AxeNodeResult[];
}

interface AxeWindow extends Window {
  axe: {
    run: (
      context: Document | Element,
      options?: Record<string, unknown>,
    ) => Promise<{ violations: AxeViolationResult[] }>;
  };
  eval: (code: string) => unknown;
}

export async function runAccessibilityAudit(
  rawHtml: string,
  options: { baseUrl?: string; isFullDocument?: boolean } = {},
): Promise<AuditEngineResult> {
  const { documentHtml, isFragment } = prepareHtmlDocument(
    rawHtml,
    options.isFullDocument ?? false,
  );

  // `runScripts: 'outside-only'` prevents untrusted <script> tags inside the audited HTML
  // from executing while allowing us to inject axe-core into the isolated jsdom window.
  const dom = new JSDOM(documentHtml, {
    url: options.baseUrl ?? 'http://localhost/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });

  try {
    const win = dom.window as unknown as AxeWindow;
    win.eval(axe.source);

    const auditTarget = isFragment
      ? (dom.window.document.querySelector('main') ?? dom.window.document.body)
      : dom.window.document;

    const disabledRules: Record<string, { enabled: boolean }> = {
      // jsdom does not implement canvas/layout paint; handled by detectInlineContrastIssues below
      'color-contrast': { enabled: false },
    };

    if (isFragment) {
      disabledRules['region'] = { enabled: false };
      disabledRules['landmark-one-main'] = { enabled: false };
      disabledRules['page-has-heading-one'] = { enabled: false };
    }

    const axeResults = await win.axe.run(auditTarget, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'],
      },
      rules: disabledRules,
    });

    const issues: RawAuditIssue[] = [];

    for (const violation of axeResults.violations) {
      const impact = normalizeImpact(violation.impact);
      const wcagCriteria = formatWcagTags(violation.tags);

      for (const node of violation.nodes) {
        if (issues.length >= MAX_ISSUES) break;
        const selector = node.target.map((t) => (Array.isArray(t) ? t.join(' ') : t)).join(', ');

        issues.push({
          ruleId: violation.id,
          impact,
          wcagCriteria,
          help: violation.help,
          description: violation.description,
          helpUrl: violation.helpUrl,
          selector: selector || 'document',
          htmlSnippet: (node.html || '').slice(0, 500),
        });
      }
      if (issues.length >= MAX_ISSUES) break;
    }

    const contrastIssues = detectInlineContrastIssues(dom.window.document);
    for (const issue of contrastIssues) {
      if (issues.length >= MAX_ISSUES) break;
      issues.push(issue);
    }

    return {
      auditedHtml: documentHtml,
      issues,
    };
  } finally {
    dom.window.close();
  }
}
