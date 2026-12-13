import { AiEnhancementPayloadSchema, type AuditIssue } from '@a11y-pilot/shared';
import type { AiEnhanceInput, AiEnhanceResult, AiProvider } from './types.js';
import { RuleBasedProvider } from './ruleBasedProvider.js';

export interface OpenAIProviderOptions {
  apiKey: string;
  model?: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
  fallbackProvider?: AiProvider;
}

function buildPrompt(input: AiEnhanceInput): string {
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

export class OpenAIProvider implements AiProvider {
  public readonly name = 'openai' as const;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly fallback: AiProvider;

  constructor(options: OpenAIProviderOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model ?? 'gpt-4o-mini';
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
      const response = await this.fetchFn('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content: 'You output strict JSON only. Never include markdown fences.',
            },
            {
              role: 'user',
              content: buildPrompt(input),
            },
          ],
        }),
      });

      if (!response.ok) {
        throw new Error(`OpenAI upstream error HTTP ${response.status}`);
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error('OpenAI returned empty content');
      }

      const parsedJson: unknown = JSON.parse(content);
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
      // Never log API keys or raw headers; cleanly fall back to deterministic rule-based provider.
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
