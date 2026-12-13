import { z } from 'zod';

export const SourceTypeSchema = z.enum(['url', 'html', 'jsx']);
export type SourceType = z.infer<typeof SourceTypeSchema>;

export const ImpactLevelSchema = z.enum(['critical', 'serious', 'moderate', 'minor']);
export type ImpactLevel = z.infer<typeof ImpactLevelSchema>;

export const IMPACT_ORDER: readonly ImpactLevel[] = [
  'critical',
  'serious',
  'moderate',
  'minor',
] as const;

export const AiProviderNameSchema = z.enum(['rule-based', 'openai', 'gemini']);
export type AiProviderName = z.infer<typeof AiProviderNameSchema>;

export const MAX_CODE_INPUT_LENGTH = 200_000;
export const MAX_URL_INPUT_LENGTH = 2_048;

export const CreateAuditRequestSchema = z
  .object({
    sourceType: SourceTypeSchema,
    input: z.string().trim().min(1, 'Input is required').max(MAX_CODE_INPUT_LENGTH),
    label: z.string().trim().max(120).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.sourceType === 'url') {
      if (data.input.length > MAX_URL_INPUT_LENGTH) {
        ctx.addIssue({
          code: z.ZodIssueCode.too_big,
          maximum: MAX_URL_INPUT_LENGTH,
          type: 'string',
          inclusive: true,
          path: ['input'],
          message: `URL must be at most ${MAX_URL_INPUT_LENGTH} characters`,
        });
        return;
      }

      try {
        const parsed = new URL(data.input);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['input'],
            message: 'URL must start with http:// or https://',
          });
        }
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['input'],
          message: 'Enter a valid http:// or https:// URL',
        });
      }
    }
  });
export type CreateAuditRequest = z.infer<typeof CreateAuditRequestSchema>;

export const AuditIssueSchema = z.object({
  ruleId: z.string().min(1),
  impact: ImpactLevelSchema,
  wcagCriteria: z.array(z.string()),
  help: z.string(),
  helpUrl: z.string(),
  selector: z.string(),
  htmlSnippet: z.string(),
  explanation: z.string(),
  suggestedFix: z.string(),
});
export type AuditIssue = z.infer<typeof AuditIssueSchema>;

export const AuditSummarySchema = z.object({
  critical: z.number().int().min(0),
  serious: z.number().int().min(0),
  moderate: z.number().int().min(0),
  minor: z.number().int().min(0),
  total: z.number().int().min(0),
});
export type AuditSummary = z.infer<typeof AuditSummarySchema>;

export const AuditRecordSchema = z.object({
  id: z.string(),
  sourceType: SourceTypeSchema,
  sourceUrl: z.string().nullable(),
  label: z.string(),
  originalCode: z.string(),
  renderedHtml: z.string(),
  fixedCode: z.string(),
  score: z.number().int().min(0).max(100),
  summary: AuditSummarySchema,
  issues: z.array(AuditIssueSchema),
  aiProvider: AiProviderNameSchema,
  aiFallbackUsed: z.boolean(),
  createdAt: z.string(),
});
export type AuditRecord = z.infer<typeof AuditRecordSchema>;

export const AuditListItemSchema = z.object({
  id: z.string(),
  sourceType: SourceTypeSchema,
  sourceUrl: z.string().nullable(),
  label: z.string(),
  score: z.number().int().min(0).max(100),
  summary: AuditSummarySchema,
  aiProvider: AiProviderNameSchema,
  createdAt: z.string(),
});
export type AuditListItem = z.infer<typeof AuditListItemSchema>;

export const AuditListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  sourceType: SourceTypeSchema.optional(),
  url: z.string().trim().max(MAX_URL_INPUT_LENGTH).optional(),
});
export type AuditListQuery = z.infer<typeof AuditListQuerySchema>;

export const PaginatedAuditsResponseSchema = z.object({
  items: z.array(AuditListItemSchema),
  pagination: z.object({
    page: z.number().int().min(1),
    limit: z.number().int().min(1),
    total: z.number().int().min(0),
    totalPages: z.number().int().min(0),
  }),
});
export type PaginatedAuditsResponse = z.infer<typeof PaginatedAuditsResponseSchema>;

export const ScoreTrendPointSchema = z.object({
  id: z.string(),
  score: z.number().int().min(0).max(100),
  totalIssues: z.number().int().min(0),
  createdAt: z.string(),
});
export type ScoreTrendPoint = z.infer<typeof ScoreTrendPointSchema>;

export const ScoreTrendResponseSchema = z.object({
  url: z.string(),
  points: z.array(ScoreTrendPointSchema),
});
export type ScoreTrendResponse = z.infer<typeof ScoreTrendResponseSchema>;

export const TrackedUrlsResponseSchema = z.object({
  urls: z.array(z.string()),
});
export type TrackedUrlsResponse = z.infer<typeof TrackedUrlsResponseSchema>;

export const HealthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  database: z.enum(['connected', 'disconnected']),
  aiProvider: AiProviderNameSchema,
  uptimeSeconds: z.number().min(0),
  timestamp: z.string(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const AiEnhancementPayloadSchema = z.object({
  explanations: z.record(
    z.string(),
    z.object({
      explanation: z.string().min(1),
      suggestedFix: z.string().min(1),
    }),
  ),
  fixedCode: z.string().min(1).optional(),
});
export type AiEnhancementPayload = z.infer<typeof AiEnhancementPayloadSchema>;

export const DiffLineSchema = z.object({
  type: z.enum(['unchanged', 'added', 'removed']),
  content: z.string(),
  oldLineNumber: z.number().int().nullable(),
  newLineNumber: z.number().int().nullable(),
});
export type DiffLine = z.infer<typeof DiffLineSchema>;

export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;
