import { describe, expect, it } from 'vitest';
import { computeContrastRatio, parseCssColor, runAccessibilityAudit } from './auditEngine.js';

describe('auditEngine (axe-core in jsdom + contrast analyzer)', () => {
  it('detects common WCAG violations in an inaccessible HTML document', async () => {
    const html = `<!DOCTYPE html>
      <html>
        <head></head>
        <body>
          <h1>Title</h1>
          <h3>Skipped heading</h3>
          <img src="logo.png" />
          <form>
            <input type="text" name="username" />
            <button type="submit"></button>
          </form>
          <a href="/about"></a>
        </body>
      </html>`;

    const result = await runAccessibilityAudit(html, { isFullDocument: true });
    const ruleIds = new Set(result.issues.map((i) => i.ruleId));

    expect(ruleIds.has('html-has-lang')).toBe(true);
    expect(ruleIds.has('document-title')).toBe(true);
    expect(ruleIds.has('image-alt')).toBe(true);
    expect(ruleIds.has('label')).toBe(true);
    expect(ruleIds.has('button-name')).toBe(true);
    expect(ruleIds.has('link-name')).toBe(true);
    expect(ruleIds.has('heading-order')).toBe(true);
  });

  it('returns zero issues for clean accessible HTML', async () => {
    const html = `<!DOCTYPE html>
      <html lang="en">
        <head><title>Accessible Page</title></head>
        <body>
          <main>
            <h1>Welcome</h1>
            <h2>Details</h2>
            <img src="hero.png" alt="Team collaborating in studio" />
            <label for="email">Email address</label>
            <input id="email" type="email" />
            <button type="submit">Subscribe</button>
            <a href="/docs">Read documentation</a>
          </main>
        </body>
      </html>`;

    const result = await runAccessibilityAudit(html, { isFullDocument: true });
    expect(result.issues).toHaveLength(0);
  });

  it('detects low color-contrast inline styles and passes high contrast styles', async () => {
    const lowContrastHtml = `
      <p style="color: #bbbbbb; background-color: #ffffff">Hard to read text</p>
    `;
    const lowResult = await runAccessibilityAudit(lowContrastHtml);
    expect(lowResult.issues.some((i) => i.ruleId === 'color-contrast')).toBe(true);

    const highContrastHtml = `
      <p style="color: #0f172a; background-color: #ffffff">Easy to read text</p>
    `;
    const highResult = await runAccessibilityAudit(highContrastHtml);
    expect(highResult.issues.some((i) => i.ruleId === 'color-contrast')).toBe(false);
  });

  it('computes accurate WCAG relative contrast ratios for hex and rgb colors', () => {
    const black = parseCssColor('#000000');
    const white = parseCssColor('rgb(255, 255, 255)');
    expect(black).not.toBeNull();
    expect(white).not.toBeNull();
    expect(computeContrastRatio(black!, white!)).toBeCloseTo(21, 1);
  });

  it('does not execute embedded script tags from untrusted HTML', async () => {
    const xssHtml = `
      <div>
        <script>document.body.innerHTML = '<img src="injected.png">';</script>
        <p>Safe text</p>
      </div>
    `;
    const result = await runAccessibilityAudit(xssHtml);
    expect(result.issues.some((i) => i.ruleId === 'image-alt')).toBe(false);
  });
});
