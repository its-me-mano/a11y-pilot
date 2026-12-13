import { Router } from 'express';
import type { AiProviderName, HealthResponse } from '@a11y-pilot/shared';
import { isDatabaseConnected } from '../db/connection.js';

export function createHealthRouter(aiProviderName: AiProviderName): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    const connected = isDatabaseConnected();
    const payload: HealthResponse = {
      status: connected ? 'ok' : 'degraded',
      database: connected ? 'connected' : 'disconnected',
      aiProvider: aiProviderName,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };

    res.status(connected ? 200 : 503).json(payload);
  });

  return router;
}
