import cors from 'cors';
import express, { type Express } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { loadConfig, type AppConfig } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createAuditsRouter } from './routes/audits.js';
import { createHealthRouter } from './routes/health.js';
import { createAiProvider } from './services/ai/providerFactory.js';
import type { AiProvider } from './services/ai/types.js';
import type { FetchHtmlOptions, FetchHtmlResult } from './services/urlFetcher.js';
import { AppError } from './utils/errors.js';

export interface CreateAppOptions {
  config?: AppConfig;
  aiProvider?: AiProvider;
  urlFetcher?: (url: string, options?: FetchHtmlOptions) => Promise<FetchHtmlResult>;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const config = options.config ?? loadConfig();
  const aiProvider = options.aiProvider ?? createAiProvider(config);

  const app = express();
  app.set('trust proxy', 1);

  app.use(helmet());

  const allowedOrigins = config.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new AppError(403, 'CORS_DENIED', 'Origin is not allowed by CORS policy.'));
      },
      methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type'],
    }),
  );

  app.use(express.json({ limit: config.MAX_BODY_SIZE }));

  const auditRateLimiter = rateLimit({
    windowMs: config.RATE_LIMIT_WINDOW_MS,
    limit: config.RATE_LIMIT_MAX,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many audit requests. Please wait a moment and try again.',
        },
      });
    },
  });

  app.use('/api/health', createHealthRouter(aiProvider.name));
  app.use(
    '/api/audits',
    createAuditsRouter({
      auditServiceDeps: {
        config,
        aiProvider,
        urlFetcher: options.urlFetcher,
      },
      auditRateLimiter,
    }),
  );

  app.use((_req, _res, next) => {
    next(new AppError(404, 'NOT_FOUND', 'The requested API route does not exist.'));
  });

  app.use(errorHandler);

  return app;
}
