import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../../config/env.js';
import type { RawAuditIssue } from '../auditEngine.js';
import { GeminiProvider } from './geminiProvider.js';
import { OpenAIProvider } from './openaiProvider.js';
import { createAiProvider } from './providerFactory.js';
import { applyRuleBasedFixes, RuleBasedProvider } from './ruleBasedProvider.js';

function makeRawIssue(ruleId: string): RawAuditIssue {
  return {
    ruleId,
    impact: 'serious',
    wcagCriteria: ['WCAG 2.0 A · SC 1.1.1'],
    help: `Fix ${ruleId}`,
    description: `Description for ${ruleId}`,
    helpUrl: `https://dequeuniversity.com/rules/axe/4.10/${ruleId}`,
    selector: 'img',
    htmlSnippet: '<img src="hero.png">',
  };
}

describe('RuleBasedProvider and deterministic fixer', () => {
  it('adds descriptive alt text to images missing alt', () => {
    const fixed = applyRuleBasedFixes('<img src="/assets/team-photo.jpg" />', 'html', [
      makeRawIssue('image-alt'),
    ]);
    expect(fixed).toContain('alt="Team photo"');
  });

  it('adds matching label with `for` in HTML and `htmlFor` in JSX', () => {
    const fixedHtml = applyRuleBasedFixes('<input type="email" name="userEmail" />', 'html', [
      makeRawIssue('label'),
    ]);
    expect(fixedHtml).toContain('<label for="field-useremail">User email</label>');
    expect(fixedHtml).toContain('id="field-useremail"');

    const fixedJsx = applyRuleBasedFixes(
      '<input type="text" name="firstName" placeholder="First name" />',
      'jsx',
      [makeRawIssue('label')],
    );
    expect(fixedJsx).toContain('<label htmlFor="field-firstname">First name</label>');
  });

  it('adds accessible names to empty buttons and empty links', () => {
    const fixedButton = applyRuleBasedFixes('<button type="button"></button>', 'html', [
      makeRawIssue('button-name'),
    ]);
    expect(fixedButton).toContain('aria-label="Action button"');

    const fixedLink = applyRuleBasedFixes('<a href="/pricing"></a>', 'html', [
      makeRawIssue('link-name'),
    ]);
    expect(fixedLink).toContain('Visit Pricing');
  });

  it('adds lang="en" on html element and fixes skipped heading order', () => {
    const html = '<html><body><h1>Main</h1><h3>Sub</h3></body></html>';
    const fixed = applyRuleBasedFixes(html, 'html', [
      makeRawIssue('html-has-lang'),
      makeRawIssue('heading-order'),
    ]);
    expect(fixed).toContain('<html lang="en">');
    expect(fixed).toContain('<h2>Sub</h2>');
  });

  it('upgrades low-contrast inline colors in both HTML and JSX', () => {
    const htmlFixed = applyRuleBasedFixes(
      '<p style="color: #aaaaaa; background-color: #ffffff">Muted</p>',
      'html',
      [makeRawIssue('color-contrast')],
    );
    expect(htmlFixed).toContain('color: #1f2937');

    const jsxFixed = applyRuleBasedFixes(
      `<p style={{ color: '#cccccc', backgroundColor: '#ffffff' }}>Muted</p>`,
      'jsx',
      [makeRawIssue('color-contrast')],
    );
    expect(jsxFixed).toContain("color: '#1f2937'");
  });

  it('produces plain-English explanations from the local lookup table', async () => {
    const provider = new RuleBasedProvider();
    const result = await provider.enhance({
      sourceType: 'html',
      originalCode: '<img src="a.png" />',
      renderedHtml: '<img src="a.png" />',
      rawIssues: [makeRawIssue('image-alt')],
    });

    expect(result.provider).toBe('rule-based');
    expect(result.fallbackUsed).toBe(false);
    expect(result.issues[0].explanation).toMatch(/Screen readers/i);
    expect(result.fixedCode).toContain('alt=');
  });
});

describe('OpenAIProvider, GeminiProvider, and providerFactory', () => {
  it('uses OpenAI validated JSON response when API succeeds', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  explanations: {
                    'image-alt': {
                      explanation: 'AI explanation for missing alt.',
                      suggestedFix: 'AI fix: add meaningful alt text.',
                    },
                  },
                  fixedCode: '<img src="a.png" alt="Product preview" />',
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const provider = new OpenAIProvider({ apiKey: 'test-secret-key', fetchFn: mockFetch });
    const result = await provider.enhance({
      sourceType: 'html',
      originalCode: '<img src="a.png" />',
      renderedHtml: '<img src="a.png" />',
      rawIssues: [makeRawIssue('image-alt')],
    });

    expect(result.provider).toBe('openai');
    expect(result.fallbackUsed).toBe(false);
    expect(result.issues[0].explanation).toBe('AI explanation for missing alt.');
    expect(result.fixedCode).toBe('<img src="a.png" alt="Product preview" />');
  });

  it('falls back to RuleBasedProvider when OpenAI returns invalid JSON or HTTP error', async () => {
    const errorFetch = vi.fn().mockResolvedValue(new Response('Server Error', { status: 500 }));
    const provider = new OpenAIProvider({ apiKey: 'sk-do-not-leak', fetchFn: errorFetch });

    const result = await provider.enhance({
      sourceType: 'html',
      originalCode: '<img src="hero.png" />',
      renderedHtml: '<img src="hero.png" />',
      rawIssues: [makeRawIssue('image-alt')],
    });

    expect(result.provider).toBe('rule-based');
    expect(result.fallbackUsed).toBe(true);
    expect(result.fixedCode).toContain('alt="Hero"');
    expect(JSON.stringify(result)).not.toContain('sk-do-not-leak');
  });

  it('uses Gemini validated JSON response and falls back on network failure', async () => {
    const okFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      explanations: {
                        'button-name': {
                          explanation: 'Gemini explanation for button name.',
                          suggestedFix: 'Gemini fix: add aria-label.',
                        },
                      },
                      fixedCode: '<button aria-label="Close"></button>',
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const geminiOk = new GeminiProvider({ apiKey: 'gemini-key', fetchFn: okFetch });
    const okResult = await geminiOk.enhance({
      sourceType: 'html',
      originalCode: '<button></button>',
      renderedHtml: '<button></button>',
      rawIssues: [makeRawIssue('button-name')],
    });
    expect(okResult.provider).toBe('gemini');
    expect(okResult.fallbackUsed).toBe(false);
    expect(okResult.fixedCode).toBe('<button aria-label="Close"></button>');

    const failFetch = vi.fn().mockRejectedValue(new Error('network down'));
    const geminiFail = new GeminiProvider({ apiKey: 'gemini-secret', fetchFn: failFetch });
    const fallbackResult = await geminiFail.enhance({
      sourceType: 'html',
      originalCode: '<button></button>',
      renderedHtml: '<button></button>',
      rawIssues: [makeRawIssue('button-name')],
    });
    expect(fallbackResult.provider).toBe('rule-based');
    expect(fallbackResult.fallbackUsed).toBe(true);
    expect(JSON.stringify(fallbackResult)).not.toContain('gemini-secret');
  });

  it('selects provider based on configured API keys', () => {
    expect(createAiProvider(loadConfig({})).name).toBe('rule-based');
    expect(createAiProvider(loadConfig({ OPENAI_API_KEY: 'key' })).name).toBe('openai');
    expect(createAiProvider(loadConfig({ GEMINI_API_KEY: 'key' })).name).toBe('gemini');
  });
});
