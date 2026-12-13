import { AiEnhancementPayloadSchema, type AuditIssue } from '@a11y-pilot/shared';
import type { AiEnhanceInput, AiEnhanceResult, AiProvider } from './types.js';
import { RuleBasedProvider } from './ruleBasedProvider.js';

export interface GeminiProviderOptions {
  apiKey: string;
  model?: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
  fallbackProvider?: AiProvider;
}

function buildGeminiPrompt(input: AiEnhanceInput): string {
  const uniqueRules = Array.from(
    new Map(
      input.rawIssues.map((issue) => [
        issue.ruleId,
        {
          ruleId: issue.ruleId,
          impact: issue.impact,
          wcagCriteria: issue.wcagCriteria,
          help: issue.help,
          sampleHtml: issue.htmlSnippet,
        },
      ]),
    ).values(),
  );

  return [
    'You are an accessibility engineer helping frontend developers fix WCAG 2.x issues.',
    'Return ONLY a valid JSON object matching this exact schema:',
    '{ "explanations": { "<ruleId>": { "explanation": "plain-English explanation", "suggestedFix": "actionable fix" } }, "fixedCode": "complete fixed source code" }',
    `Source type: ${input.sourceType}`,
    `Detected issues: ${JSON.stringify(uniqueRules)}`,
    'Original code:',
    input.originalCode.slice(0, 12_000),
  ].join('\n\n');
}

export class GeminiProvider implements AiProvider {
  public readonly name = 'gemini' as const;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly fallback: AiProvider;

  constructor(options: GeminiProviderOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model ?? 'gemini-2.0-flash';
    this.timeoutMs = options.timeoutMs ?? 12_000;
    this.fetchFn = options.fetchFn ?? fetch;
    this.fallback = options.fallbackProvider ?? new RuleBasedProvider();
  }

  public async enhance(input: AiEnhanceInput): Promise<AiEnhanceResult> {
    if (input.rawIssues.length === 0) {
      return {
        issues: [],
        fixedCode: input.originalCode,
        provider: this.name,
        fallbackUsed: false,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`;
      const response = await this.fetchFn(endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.apiKey,
        },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [{ text: buildGeminiPrompt(input) }],
            },
          ],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
          },
        }),
      });

      if (!response.ok) {
        throw new Error(`Gemini upstream error HTTP ${response.status}`);
      }

      const data = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        throw new Error('Gemini returned empty content');
      }

      const parsedJson: unknown = JSON.parse(text);
      const validated = AiEnhancementPayloadSchema.parse(parsedJson);
      const baseline = await this.fallback.enhance(input);

      const issues: AuditIssue[] = baseline.issues.map((issue) => {
        const aiEntry = validated.explanations[issue.ruleId];
        if (!aiEntry) return issue;
        return {
          ...issue,
          explanation: aiEntry.explanation,
          suggestedFix: aiEntry.suggestedFix,
        };
      });

      return {
        issues,
        fixedCode: validated.fixedCode ?? baseline.fixedCode,
        provider: this.name,
        fallbackUsed: false,
      };
    } catch {
      const fallbackResult = await this.fallback.enhance(input);
      return {
        ...fallbackResult,
        fallbackUsed: true,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
