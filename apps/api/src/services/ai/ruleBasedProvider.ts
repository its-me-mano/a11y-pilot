import type { AuditIssue, SourceType } from '@a11y-pilot/shared';
import type { RawAuditIssue } from '../auditEngine.js';
import { computeContrastRatio, parseCssColor } from '../auditEngine.js';
import type { AiEnhanceInput, AiEnhanceResult, AiProvider } from './types.js';

interface RuleGuidance {
  explanation: string;
  suggestedFix: string;
}

export const RULE_GUIDANCE_MAP: Record<string, RuleGuidance> = {
  'image-alt': {
    explanation:
      'Screen readers announce images using their `alt` text. Without an `alt` attribute, blind and low-vision users hear the raw filename or nothing at all.',
    suggestedFix:
      'Add a concise, meaningful `alt="..."` describing the image content, or `alt=""` if the image is purely decorative.',
  },
  label: {
    explanation:
      'Every form input needs a programmatically associated label so screen readers announce what data is expected and users can click the label to focus the control.',
    suggestedFix:
      'Add a `<label for="field-id">` (or `htmlFor` in JSX) matching the input `id`, or provide an `aria-label` when a visible label is not feasible.',
  },
  'button-name': {
    explanation:
      'An icon-only or empty `<button>` has no accessible name, so assistive technologies only announce "button" without telling users what activating it will do.',
    suggestedFix:
      'Add visible button text, visually hidden screen-reader text, or a descriptive `aria-label="..."` attribute.',
  },
  'color-contrast': {
    explanation:
      'Low contrast between text and its background makes content hard or impossible to read for people with low vision, color-vision deficiency, or glare on mobile screens.',
    suggestedFix:
      'Use text and background colors with at least a 4.5:1 contrast ratio for normal text (3:1 for large text >= 24px or bold >= 18.66px). For example, darken text to `#1f2937` on light backgrounds.',
  },
  'html-has-lang': {
    explanation:
      'Screen readers rely on the `lang` attribute on `<html>` to select the right pronunciation rules and voice profile for the page.',
    suggestedFix:
      'Add a valid BCP 47 language code to the root element, such as `<html lang="en">`.',
  },
  'heading-order': {
    explanation:
      'Skipping heading levels (for example jumping from `<h1>` straight to `<h3>`) breaks the document outline that screen reader users use to scan and navigate sections.',
    suggestedFix:
      'Use sequential heading levels (`<h1>`, then `<h2>`, then `<h3>`) and style visual font sizes with CSS classes rather than choosing heading tags for size.',
  },
  'link-name': {
    explanation:
      'Links without discernible text (such as empty anchors or unlabeled icon links) do not communicate their destination to keyboard and screen reader users.',
    suggestedFix:
      'Include clear link text inside the `<a>` tag (avoid generic text like "click here") or add an `aria-label="..."` describing the destination.',
  },
  'document-title': {
    explanation:
      'The `<title>` element is the first thing screen readers announce when a page loads and identifies the page in browser tabs and bookmarks.',
    suggestedFix: 'Add a unique, descriptive `<title>` element inside `<head>`.',
  },
  'select-name': {
    explanation:
      'A `<select>` dropdown without an accessible name leaves assistive technology users unsure what option they are choosing.',
    suggestedFix:
      'Associate a `<label>` via `for`/`htmlFor` and `id`, or add an `aria-label` attribute to the `<select>` element.',
  },
  'input-button-name': {
    explanation:
      'Input buttons (`type="submit"`, `type="button"`, `type="reset"`) require discernible text so users know what action the button performs.',
    suggestedFix:
      'Provide a non-empty `value="..."` or `aria-label="..."` on the `<input>` element.',
  },
  'frame-title': {
    explanation:
      'Screen reader users navigating by frames rely on the `title` attribute to decide whether to enter or skip an `<iframe>`.',
    suggestedFix: 'Add a descriptive `title="..."` attribute summarizing the embedded content.',
  },
  'aria-valid-attr': {
    explanation:
      'Misspelled or invalid `aria-*` attributes are ignored by browsers and assistive technologies, silently breaking intended accessibility semantics.',
    suggestedFix: 'Correct the attribute name to a valid WAI-ARIA 1.2 attribute or remove it.',
  },
  'aria-required-attr': {
    explanation:
      'Certain ARIA roles require companion state or property attributes (for example `role="checkbox"` requires `aria-checked`) to work reliably with assistive tech.',
    suggestedFix:
      'Add the required ARIA attribute(s) for this role or switch to a native HTML element.',
  },
  'aria-hidden-focus': {
    explanation:
      'Placing focusable elements inside `aria-hidden="true"` lets keyboard users tab into controls that are invisible to screen readers.',
    suggestedFix:
      'Remove `aria-hidden="true"` from ancestors of interactive controls, or disable focus with `tabindex="-1"` and `disabled` when hidden.',
  },
  'duplicate-id': {
    explanation:
      'Duplicate `id` attributes break `<label for>`, `aria-labelledby`, and `aria-describedby` associations because browsers only match the first element.',
    suggestedFix: 'Ensure every `id` value in the document is unique.',
  },
  'landmark-one-main': {
    explanation:
      'A `<main>` landmark lets screen reader and keyboard users jump directly to the primary content of a page.',
    suggestedFix: 'Wrap the primary page content in a single `<main>` element.',
  },
  'page-has-heading-one': {
    explanation:
      'A top-level `<h1>` heading gives users a clear entry point to understand the main topic of the page.',
    suggestedFix: 'Add one descriptive `<h1>` heading near the start of `<main>`.',
  },
  region: {
    explanation:
      'Content placed outside semantic landmarks (`<header>`, `<nav>`, `<main>`, `<footer>`) can be missed by users navigating by page regions.',
    suggestedFix: 'Move top-level content inside an appropriate semantic landmark element.',
  },
  tabindex: {
    explanation:
      'Positive `tabindex` values (greater than 0) override natural DOM focus order and create confusing keyboard navigation.',
    suggestedFix:
      'Remove positive `tabindex` values and rely on semantic DOM order with `tabindex="0"` or `tabindex="-1"` when needed.',
  },
  'meta-viewport': {
    explanation:
      'Disabling pinch-to-zoom (`user-scalable=no` or low `maximum-scale`) prevents low-vision mobile users from enlarging text.',
    suggestedFix:
      'Use `<meta name="viewport" content="width=device-width, initial-scale=1">` without disabling zoom.',
  },
  'form-field-multiple-labels': {
    explanation:
      'Multiple `<label>` elements pointing to the same form field are announced inconsistently across screen readers.',
    suggestedFix:
      'Use a single `<label>` per form control and use `aria-describedby` for secondary helper text.',
  },
};

export function explainIssueRuleBased(raw: RawAuditIssue): AuditIssue {
  const guidance = RULE_GUIDANCE_MAP[raw.ruleId];
  return {
    ruleId: raw.ruleId,
    impact: raw.impact,
    wcagCriteria: raw.wcagCriteria,
    help: raw.help,
    helpUrl: raw.helpUrl,
    selector: raw.selector,
    htmlSnippet: raw.htmlSnippet,
    explanation:
      guidance?.explanation ??
      `${raw.description} This can create barriers for people navigating with assistive technology or keyboards.`,
    suggestedFix:
      guidance?.suggestedFix ??
      `${raw.help}. Review the affected element (${raw.selector}) and ensure semantic HTML and accessible names are provided.`,
  };
}

function humanizeToken(raw: string): string {
  const base = raw
    .split(/[/?#]/)
    .filter(Boolean)
    .pop()
    ?.replace(/\.[a-z0-9]+$/i, '');
  if (!base) return '';
  const words = base
    .replace(/[-_]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim();
  if (!words) return '';
  return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase();
}

function fixMissingLang(code: string): string {
  return code.replace(/<html(?![^>]*\blang\s*=)(\s*[^>]*)>/i, (_match, attrs: string) => {
    const trimmed = attrs.trim();
    return trimmed ? `<html lang="en" ${trimmed}>` : `<html lang="en">`;
  });
}

function fixMissingDocumentTitle(code: string): string {
  if (/<title[\s>][\s\S]*?<\/title>/i.test(code)) {
    return code;
  }
  if (/<head[^>]*>/i.test(code)) {
    return code.replace(/(<head[^>]*>)/i, '$1\n    <title>Accessible Page</title>');
  }
  return code;
}

function fixMissingImageAlt(code: string): string {
  return code.replace(/<img\b([^>]*?)(\/?)>/gi, (full, attrs: string, selfClose: string) => {
    if (/\balt\s*=/i.test(attrs)) {
      return full;
    }
    const srcMatch = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(attrs);
    const derived = srcMatch ? humanizeToken(srcMatch[1]) : '';
    const altText = derived || 'Descriptive image text';
    const cleanAttrs = attrs.trimEnd();
    return `<img${cleanAttrs} alt="${altText}"${selfClose ? ' /' : ''}>`;
  });
}

function fixMissingFormLabels(code: string, isJsx: boolean): string {
  const labelForAttr = isJsx ? 'htmlFor' : 'for';
  let autoIndex = 1;

  // Skip inputs that already have an aria-label, aria-labelledby, title, or are buttons/hidden
  return code.replace(
    /<(input|select|textarea)\b([^>]*?)(\/?)>/gi,
    (full, tag: string, attrs: string, selfClose: string) => {
      const lowerTag = tag.toLowerCase();
      if (lowerTag === 'input') {
        const typeMatch = /\btype\s*=\s*["']([^"']+)["']/i.exec(attrs);
        const inputType = typeMatch ? typeMatch[1].toLowerCase() : 'text';
        if (['hidden', 'submit', 'button', 'reset', 'image'].includes(inputType)) {
          return full;
        }
      }

      if (/\b(?:aria-label|aria-labelledby|title)\s*=/i.test(attrs)) {
        return full;
      }

      const idMatch = /\bid\s*=\s*["']([^"']+)["']/i.exec(attrs);
      if (idMatch) {
        const existingId = idMatch[1];
        const escapedId = existingId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const hasMatchingLabel = new RegExp(
          `<label\\b[^>]*\\b(?:for|htmlFor)\\s*=\\s*["']${escapedId}["']`,
          'i',
        ).test(code);
        if (hasMatchingLabel) {
          return full;
        }
      }

      const nameMatch = /\bname\s*=\s*["']([^"']+)["']/i.exec(attrs);
      const placeholderMatch = /\bplaceholder\s*=\s*["']([^"']+)["']/i.exec(attrs);
      const labelText =
        (placeholderMatch && placeholderMatch[1].trim()) ||
        (nameMatch && humanizeToken(nameMatch[1])) ||
        (idMatch && humanizeToken(idMatch[1])) ||
        `Field ${autoIndex}`;

      const fieldId =
        idMatch?.[1] ||
        (nameMatch?.[1]
          ? `field-${nameMatch[1].toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
          : `field-${autoIndex}`);
      autoIndex += 1;

      const updatedAttrs = idMatch ? attrs.trimEnd() : `${attrs.trimEnd()} id="${fieldId}"`;
      const fixedControl = `<${tag}${updatedAttrs}${selfClose ? ' /' : ''}>`;
      return `<label ${labelForAttr}="${fieldId}">${labelText}</label>${fixedControl}`;
    },
  );
}

function fixEmptyButtons(code: string): string {
  return code.replace(
    /<button\b([^>]*)>([\s\S]*?)<\/button>/gi,
    (full, attrs: string, inner: string) => {
      if (/\b(?:aria-label|aria-labelledby|title)\s*=/i.test(attrs)) {
        return full;
      }
      const visibleText = inner.replace(/<[^>]+>/g, '').trim();
      if (visibleText.length > 0) {
        return full;
      }
      const hasIconContent = inner.trim().length > 0;
      if (hasIconContent) {
        return `<button${attrs} aria-label="Action button">${inner}</button>`;
      }
      return `<button${attrs} aria-label="Action button">Action</button>`;
    },
  );
}

function fixEmptyLinks(code: string): string {
  return code.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (full, attrs: string, inner: string) => {
    if (/\b(?:aria-label|aria-labelledby|title)\s*=/i.test(attrs)) {
      return full;
    }
    const visibleText = inner.replace(/<[^>]+>/g, '').trim();
    if (visibleText.length > 0) {
      return full;
    }
    const hrefMatch = /\bhref\s*=\s*["']([^"']+)["']/i.exec(attrs);
    const derived = hrefMatch ? humanizeToken(hrefMatch[1]) : '';
    const linkLabel = derived ? `Visit ${derived}` : 'Read more';

    if (inner.trim().length > 0) {
      return `<a${attrs} aria-label="${linkLabel}">${inner}</a>`;
    }
    return `<a${attrs}>${linkLabel}</a>`;
  });
}

function fixHeadingOrder(code: string): string {
  let lastLevel = 0;
  const openStack: Array<{ original: number; fixed: number }> = [];

  return code.replace(
    /<(\/?)h([1-6])(\b[^>]*)>/gi,
    (full, slash: string, levelStr: string, rest: string) => {
      const level = Number(levelStr);
      if (slash === '/') {
        const popped = openStack.pop();
        const targetLevel = popped && popped.original === level ? popped.fixed : level;
        return `</h${targetLevel}>`;
      }

      let fixedLevel = level;
      if (lastLevel > 0 && level > lastLevel + 1) {
        fixedLevel = lastLevel + 1;
      }
      lastLevel = fixedLevel;
      openStack.push({ original: level, fixed: fixedLevel });
      return fixedLevel === level ? full : `<h${fixedLevel}${rest}>`;
    },
  );
}

function chooseAccessibleColorForBg(bgRaw: string | undefined): string {
  const bg = parseCssColor(bgRaw) ?? { r: 255, g: 255, b: 255 };
  const darkText = { r: 31, g: 41, b: 55 }; // #1f2937
  const lightText = { r: 248, g: 250, b: 252 }; // #f8fafc
  return computeContrastRatio(darkText, bg) >= computeContrastRatio(lightText, bg)
    ? '#1f2937'
    : '#f8fafc';
}

function fixLowContrastInlineStyles(code: string, isJsx: boolean): string {
  if (isJsx) {
    // Fix JSX inline style objects: style={{ color: '#aaa', backgroundColor: '#fff' }}
    return code.replace(/style=\{\{([\s\S]*?)\}\}/g, (full, body: string) => {
      const colorMatch = /\bcolor\s*:\s*['"]([^'"]+)['"]/.exec(body);
      if (!colorMatch) return full;
      const fg = parseCssColor(colorMatch[1]);
      if (!fg) return full;

      const bgMatch = /\bbackground(?:Color)?\s*:\s*['"]([^'"]+)['"]/.exec(body);
      const bg = parseCssColor(bgMatch?.[1]) ?? { r: 255, g: 255, b: 255 };
      if (computeContrastRatio(fg, bg) >= 4.5) return full;

      const accessible = chooseAccessibleColorForBg(bgMatch?.[1]);
      const updatedBody = body.replace(/(\bcolor\s*:\s*)(['"])[^'"]+\2/, `$1'${accessible}'`);
      return `style={{${updatedBody}}}`;
    });
  }

  // Fix HTML inline style attributes: style="color: #aaa; background-color: #fff"
  return code.replace(/style=(["'])([^"']*)\1/gi, (full, quote: string, body: string) => {
    const colorMatch = /(?:^|;)\s*color\s*:\s*([^;]+)/i.exec(body);
    if (!colorMatch) return full;
    const fg = parseCssColor(colorMatch[1]);
    if (!fg) return full;

    const bgMatch = /(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/i.exec(body);
    const bg = parseCssColor(bgMatch?.[1]) ?? { r: 255, g: 255, b: 255 };
    if (computeContrastRatio(fg, bg) >= 4.5) return full;

    const accessible = chooseAccessibleColorForBg(bgMatch?.[1]);
    const updatedBody = body.replace(/(^|;)(\s*color\s*:\s*)([^;]+)/i, `$1$2${accessible}`);
    return `style=${quote}${updatedBody}${quote}`;
  });
}

function fixMissingFrameTitle(code: string): string {
  return code.replace(
    /<iframe\b(?![^>]*\btitle\s*=)([^>]*)>/gi,
    '<iframe$1 title="Embedded content">',
  );
}

export function applyRuleBasedFixes(
  originalCode: string,
  sourceType: SourceType,
  issues: readonly Pick<RawAuditIssue, 'ruleId'>[],
): string {
  if (issues.length === 0) {
    return originalCode;
  }

  const ruleIds = new Set(issues.map((i) => i.ruleId));
  const isJsx = sourceType === 'jsx';
  let fixed = originalCode;

  if (ruleIds.has('html-has-lang')) {
    fixed = fixMissingLang(fixed);
  }
  if (ruleIds.has('document-title')) {
    fixed = fixMissingDocumentTitle(fixed);
  }
  if (ruleIds.has('image-alt')) {
    fixed = fixMissingImageAlt(fixed);
  }
  if (ruleIds.has('label') || ruleIds.has('select-name')) {
    fixed = fixMissingFormLabels(fixed, isJsx);
  }
  if (ruleIds.has('button-name')) {
    fixed = fixEmptyButtons(fixed);
  }
  if (ruleIds.has('link-name')) {
    fixed = fixEmptyLinks(fixed);
  }
  if (ruleIds.has('heading-order')) {
    fixed = fixHeadingOrder(fixed);
  }
  if (ruleIds.has('color-contrast')) {
    fixed = fixLowContrastInlineStyles(fixed, isJsx);
  }
  if (ruleIds.has('frame-title')) {
    fixed = fixMissingFrameTitle(fixed);
  }

  return fixed;
}

export class RuleBasedProvider implements AiProvider {
  public readonly name = 'rule-based' as const;

  public async enhance(input: AiEnhanceInput): Promise<AiEnhanceResult> {
    const issues = input.rawIssues.map(explainIssueRuleBased);
    const fixedCode = applyRuleBasedFixes(input.originalCode, input.sourceType, input.rawIssues);

    return {
      issues,
      fixedCode,
      provider: this.name,
      fallbackUsed: false,
    };
  }
}
