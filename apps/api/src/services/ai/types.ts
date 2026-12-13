import type { AiProviderName, AuditIssue, SourceType } from '@a11y-pilot/shared';
import type { RawAuditIssue } from '../auditEngine.js';

export interface AiEnhanceInput {
  sourceType: SourceType;
  originalCode: string;
  renderedHtml: string;
  rawIssues: RawAuditIssue[];
}

export interface AiEnhanceResult {
  issues: AuditIssue[];
  fixedCode: string;
  provider: AiProviderName;
  fallbackUsed: boolean;
}

export interface AiProvider {
  readonly name: AiProviderName;
  enhance(input: AiEnhanceInput): Promise<AiEnhanceResult>;
}
