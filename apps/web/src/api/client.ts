import type {
  AuditRecord,
  CreateAuditRequest,
  HealthResponse,
  PaginatedAuditsResponse,
  ScoreTrendResponse,
  SourceType,
  TrackedUrlsResponse,
} from '@a11y-pilot/shared';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const body = (await response.json().catch(() => null)) as {
    error?: { code?: string; message?: string };
  } | null;

  if (!response.ok) {
    throw new ApiClientError(
      response.status,
      body?.error?.code ?? 'REQUEST_FAILED',
      body?.error?.message ?? `Request failed with status ${response.status}`,
    );
  }

  return body as T;
}

export function createAudit(payload: CreateAuditRequest): Promise<AuditRecord> {
  return requestJson<AuditRecord>('/api/audits', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function listAudits(params: {
  page?: number;
  limit?: number;
  sourceType?: SourceType | '';
}): Promise<PaginatedAuditsResponse> {
  const query = new URLSearchParams();
  if (params.page) query.set('page', String(params.page));
  if (params.limit) query.set('limit', String(params.limit));
  if (params.sourceType) query.set('sourceType', params.sourceType);
  const qs = query.toString();
  return requestJson<PaginatedAuditsResponse>(`/api/audits${qs ? `?${qs}` : ''}`);
}

export function getAuditById(id: string): Promise<AuditRecord> {
  return requestJson<AuditRecord>(`/api/audits/${encodeURIComponent(id)}`);
}

export function deleteAuditById(id: string): Promise<void> {
  return requestJson<void>(`/api/audits/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function getTrackedUrls(): Promise<TrackedUrlsResponse> {
  return requestJson<TrackedUrlsResponse>('/api/audits/urls');
}

export function getScoreTrend(url: string): Promise<ScoreTrendResponse> {
  const qs = new URLSearchParams({ url }).toString();
  return requestJson<ScoreTrendResponse>(`/api/audits/trends?${qs}`);
}

export function getHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>('/api/health');
}
