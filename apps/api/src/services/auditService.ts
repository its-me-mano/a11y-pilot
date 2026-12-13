import {
  buildAuditSummary,
  calculateAuditScore,
  type AuditRecord,
  type CreateAuditRequest,
} from '@a11y-pilot/shared';
import type { AppConfig } from '../config/env.js';
import { AuditModel, toAuditRecord } from '../models/Audit.js';
import type { AiProvider } from './ai/types.js';
import { runAccessibilityAudit } from './auditEngine.js';
import { renderJsxToStaticHtml } from './jsxRenderer.js';
import { fetchSafeHtml, type FetchHtmlOptions, type FetchHtmlResult } from './urlFetcher.js';

export interface AuditServiceDeps {
  config: AppConfig;
  aiProvider: AiProvider;
  urlFetcher?: (url: string, options?: FetchHtmlOptions) => Promise<FetchHtmlResult>;
}

function normalizeUrlForHistory(urlString: string): string {
  const parsed = new URL(urlString);
  parsed.hash = '';
  if (parsed.pathname !== '/' && parsed.pathname.endsWith('/')) {
    parsed.pathname = parsed.pathname.slice(0, -1);
  }
  return parsed.toString();
}

function deriveDefaultLabel(request: CreateAuditRequest, sourceUrl: string | null): string {
  if (request.label && request.label.trim().length > 0) {
    return request.label.trim();
  }
  if (sourceUrl) {
    const parsed = new URL(sourceUrl);
    return `${parsed.hostname}${parsed.pathname === '/' ? '' : parsed.pathname}`.slice(0, 120);
  }
  if (request.sourceType === 'jsx') {
    const fnMatch = /(?:function|const)\s+([A-Z][A-Za-z0-9_]*)/.exec(request.input);
    return fnMatch ? `${fnMatch[1]}.tsx` : 'React Component';
  }
  return 'HTML Snippet';
}

export async function createAndSaveAudit(
  request: CreateAuditRequest,
  deps: AuditServiceDeps,
): Promise<AuditRecord> {
  const fetcher = deps.urlFetcher ?? fetchSafeHtml;

  let sourceUrl: string | null = null;
  let originalCode = request.input;
  let htmlToAudit = request.input;
  let isFullDocument = false;

  if (request.sourceType === 'url') {
    const fetched = await fetcher(request.input, {
      timeoutMs: deps.config.FETCH_TIMEOUT_MS,
      maxBytes: deps.config.MAX_FETCH_BYTES,
    });
    sourceUrl = normalizeUrlForHistory(fetched.finalUrl);
    originalCode = fetched.html;
    htmlToAudit = fetched.html;
    isFullDocument = true;
  } else if (request.sourceType === 'jsx') {
    htmlToAudit = renderJsxToStaticHtml(request.input);
    isFullDocument = false;
  } else {
    isFullDocument = /<html[\s>]/i.test(request.input);
  }

  const engineResult = await runAccessibilityAudit(htmlToAudit, {
    baseUrl: sourceUrl ?? 'http://localhost/',
    isFullDocument,
  });

  const enhanced = await deps.aiProvider.enhance({
    sourceType: request.sourceType,
    originalCode,
    renderedHtml: engineResult.auditedHtml,
    rawIssues: engineResult.issues,
  });

  const summary = buildAuditSummary(enhanced.issues);
  const score = calculateAuditScore(summary);
  const label = deriveDefaultLabel(request, sourceUrl);

  const created = await AuditModel.create({
    sourceType: request.sourceType,
    sourceUrl,
    label,
    originalCode,
    renderedHtml: engineResult.auditedHtml,
    fixedCode: enhanced.fixedCode,
    score,
    summary,
    issues: enhanced.issues,
    aiProvider: enhanced.provider,
    aiFallbackUsed: enhanced.fallbackUsed,
  });

  return toAuditRecord(created);
}
