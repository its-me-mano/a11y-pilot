import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { loadConfig } from '../config/env.js';
import { connectToDatabase, disconnectFromDatabase } from '../db/connection.js';
import { AuditModel } from '../models/Audit.js';

describe('API integration tests (Supertest + mongodb-memory-server)', () => {
  let mongoServer: MongoMemoryServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectToDatabase(mongoServer.getUri());
  });

  beforeEach(async () => {
    await AuditModel.deleteMany({});
  });

  afterAll(async () => {
    await disconnectFromDatabase();
    await mongoServer.stop();
  });

  function buildTestApp(
    overrides: {
      rateLimitMax?: number;
      urlFetcher?: (url: string) => Promise<{ finalUrl: string; html: string }>;
    } = {},
  ) {
    const config = loadConfig({
      NODE_ENV: 'test',
      CORS_ORIGIN: 'http://localhost:5173',
      RATE_LIMIT_MAX: String(overrides.rateLimitMax ?? 100),
      RATE_LIMIT_WINDOW_MS: '60000',
    });
    return createApp({
      config,
      urlFetcher: overrides.urlFetcher,
    });
  }

  it('GET /api/health returns healthy status when MongoDB is connected', async () => {
    const app = buildTestApp();
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.database).toBe('connected');
    expect(res.body.aiProvider).toBe('rule-based');
  });

  it('POST /api/audits audits an HTML snippet, computes score, proposes fix, and persists to MongoDB', async () => {
    const app = buildTestApp();
    const res = await request(app).post('/api/audits').send({
      sourceType: 'html',
      label: 'Hero Section',
      input: '<html><body><img src="banner.png" /><button></button></body></html>',
    });

    expect(res.status).toBe(201);
    expect(res.body.id).toBeTruthy();
    expect(res.body.label).toBe('Hero Section');
    expect(res.body.score).toBeLessThan(100);
    expect(res.body.summary.total).toBeGreaterThanOrEqual(3);
    expect(res.body.fixedCode).toContain('<html lang="en">');
    expect(res.body.fixedCode).toContain('alt="Banner"');
    expect(res.body.fixedCode).toContain('aria-label="Action button"');

    const saved = await AuditModel.findById(res.body.id);
    expect(saved).not.toBeNull();
  });

  it('POST /api/audits renders React (JSX) in sandbox and returns JSX-safe fixed code', async () => {
    const app = buildTestApp();
    const res = await request(app)
      .post('/api/audits')
      .send({
        sourceType: 'jsx',
        input: `export default function SignupForm() {
          return (
            <form>
              <input type="email" name="email" />
              <button type="submit"></button>
            </form>
          );
        }`,
      });

    expect(res.status).toBe(201);
    expect(res.body.sourceType).toBe('jsx');
    expect(res.body.label).toBe('SignupForm.tsx');
    expect(res.body.issues.some((i: { ruleId: string }) => i.ruleId === 'label')).toBe(true);
    expect(res.body.fixedCode).toContain('htmlFor=');
  });

  it('POST /api/audits validates input and rejects private localhost URLs (SSRF)', async () => {
    const app = buildTestApp();

    const invalidRes = await request(app)
      .post('/api/audits')
      .send({ sourceType: 'html', input: '' });
    expect(invalidRes.status).toBe(400);
    expect(invalidRes.body.error.code).toBe('VALIDATION_ERROR');

    const ssrfRes = await request(app)
      .post('/api/audits')
      .send({ sourceType: 'url', input: 'http://127.0.0.1:4000/api/health' });
    expect(ssrfRes.status).toBe(400);
    expect(ssrfRes.body.error.code).toBe('SSRF_BLOCKED');
  });

  it('GET /api/audits supports pagination and filtering by sourceType', async () => {
    const mockFetcher = vi.fn().mockResolvedValue({
      finalUrl: 'https://example.com/',
      html: '<html lang="en"><head><title>Ex</title></head><body><main><h1>Hi</h1></main></body></html>',
    });
    const app = buildTestApp({ urlFetcher: mockFetcher });

    await request(app)
      .post('/api/audits')
      .send({ sourceType: 'html', input: '<img src="a.png" />', label: 'HTML 1' });
    await request(app)
      .post('/api/audits')
      .send({ sourceType: 'html', input: '<img src="b.png" />', label: 'HTML 2' });
    await request(app)
      .post('/api/audits')
      .send({ sourceType: 'url', input: 'https://example.com', label: 'URL 1' });

    const page1 = await request(app).get('/api/audits?page=1&limit=2');
    expect(page1.status).toBe(200);
    expect(page1.body.items).toHaveLength(2);
    expect(page1.body.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });

    const onlyUrl = await request(app).get('/api/audits?sourceType=url');
    expect(onlyUrl.status).toBe(200);
    expect(onlyUrl.body.items).toHaveLength(1);
    expect(onlyUrl.body.items[0].sourceType).toBe('url');
  });

  it('GET /api/audits/urls and /api/audits/trends track URL scores chronologically', async () => {
    let callCount = 0;
    const mockFetcher = vi.fn().mockImplementation(async () => {
      callCount += 1;
      if (callCount === 1) {
        return {
          finalUrl: 'https://example.com/pricing',
          html: '<html><body><img src="plan.png" /></body></html>',
        };
      }
      return {
        finalUrl: 'https://example.com/pricing',
        html: '<html lang="en"><head><title>Pricing</title></head><body><main><h1>Pricing</h1><img src="plan.png" alt="Plan" /></main></body></html>',
      };
    });

    const app = buildTestApp({ urlFetcher: mockFetcher });

    await request(app)
      .post('/api/audits')
      .send({ sourceType: 'url', input: 'https://example.com/pricing' });
    await request(app)
      .post('/api/audits')
      .send({ sourceType: 'url', input: 'https://example.com/pricing' });

    const urlsRes = await request(app).get('/api/audits/urls');
    expect(urlsRes.status).toBe(200);
    expect(urlsRes.body.urls).toEqual(['https://example.com/pricing']);

    const trendRes = await request(app).get(
      '/api/audits/trends?url=https%3A%2F%2Fexample.com%2Fpricing',
    );
    expect(trendRes.status).toBe(200);
    expect(trendRes.body.points).toHaveLength(2);
    expect(trendRes.body.points[1].score).toBeGreaterThan(trendRes.body.points[0].score);
  });

  it('GET /api/audits/:id and DELETE /api/audits/:id handle valid, invalid, and missing IDs', async () => {
    const app = buildTestApp();

    const created = await request(app)
      .post('/api/audits')
      .send({ sourceType: 'html', input: '<p>Hello</p>', label: 'Clean snippet' });
    const id = created.body.id as string;

    const getRes = await request(app).get(`/api/audits/${id}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.label).toBe('Clean snippet');

    const badIdRes = await request(app).get('/api/audits/not-a-valid-id');
    expect(badIdRes.status).toBe(400);

    const delRes = await request(app).delete(`/api/audits/${id}`);
    expect(delRes.status).toBe(204);

    const missingRes = await request(app).get(`/api/audits/${id}`);
    expect(missingRes.status).toBe(404);
  });

  it('enforces rate limiting on POST /api/audits', async () => {
    const app = buildTestApp({ rateLimitMax: 2 });

    const r1 = await request(app)
      .post('/api/audits')
      .send({ sourceType: 'html', input: '<p>1</p>' });
    const r2 = await request(app)
      .post('/api/audits')
      .send({ sourceType: 'html', input: '<p>2</p>' });
    const r3 = await request(app)
      .post('/api/audits')
      .send({ sourceType: 'html', input: '<p>3</p>' });

    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);
    expect(r3.status).toBe(429);
    expect(r3.body.error.code).toBe('RATE_LIMITED');
  });
});
