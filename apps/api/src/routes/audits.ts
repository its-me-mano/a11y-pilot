import { Router, type RequestHandler } from 'express';
import mongoose from 'mongoose';
import {
  AuditListQuerySchema,
  CreateAuditRequestSchema,
  type PaginatedAuditsResponse,
  type ScoreTrendResponse,
  type TrackedUrlsResponse,
} from '@a11y-pilot/shared';
import { AuditModel, toAuditListItem, toAuditRecord } from '../models/Audit.js';
import { createAndSaveAudit, type AuditServiceDeps } from '../services/auditService.js';
import { AppError } from '../utils/errors.js';

export interface AuditsRouterOptions {
  auditServiceDeps: AuditServiceDeps;
  auditRateLimiter: RequestHandler;
}

export function createAuditsRouter(options: AuditsRouterOptions): Router {
  const router = Router();

  router.post('/', options.auditRateLimiter, async (req, res, next) => {
    try {
      const parsed = CreateAuditRequestSchema.parse(req.body);
      const record = await createAndSaveAudit(parsed, options.auditServiceDeps);
      res.status(201).json(record);
    } catch (err) {
      next(err);
    }
  });

  router.get('/', async (req, res, next) => {
    try {
      const query = AuditListQuerySchema.parse(req.query);
      const filter: Record<string, unknown> = {};

      if (query.sourceType) {
        filter.sourceType = query.sourceType;
      }
      if (query.url) {
        filter.sourceUrl = query.url;
      }

      const skip = (query.page - 1) * query.limit;
      const [docs, total] = await Promise.all([
        AuditModel.find(filter)
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(query.limit)
          .select('sourceType sourceUrl label score summary aiProvider createdAt')
          .lean(),
        AuditModel.countDocuments(filter),
      ]);

      const response: PaginatedAuditsResponse = {
        items: docs.map((doc) => toAuditListItem(doc)),
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };

      res.json(response);
    } catch (err) {
      next(err);
    }
  });

  router.get('/urls', async (_req, res, next) => {
    try {
      const urls = await AuditModel.distinct('sourceUrl', {
        sourceType: 'url',
        sourceUrl: { $ne: null },
      });
      const sorted = urls.filter((u): u is string => typeof u === 'string').sort();
      const response: TrackedUrlsResponse = { urls: sorted };
      res.json(response);
    } catch (err) {
      next(err);
    }
  });

  router.get('/trends', async (req, res, next) => {
    try {
      const url = typeof req.query.url === 'string' ? req.query.url.trim() : '';
      if (!url) {
        throw new AppError(400, 'MISSING_URL_PARAM', 'Query parameter "url" is required.');
      }

      const docs = await AuditModel.find({ sourceType: 'url', sourceUrl: url })
        .sort({ createdAt: 1 })
        .limit(50)
        .select('score summary.total createdAt')
        .lean();

      const response: ScoreTrendResponse = {
        url,
        points: docs.map((doc) => ({
          id: doc._id.toString(),
          score: doc.score,
          totalIssues: doc.summary.total,
          createdAt: doc.createdAt.toISOString(),
        })),
      };

      res.json(response);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const { id } = req.params;
      if (!mongoose.isValidObjectId(id)) {
        throw new AppError(400, 'INVALID_ID', 'Audit ID is not a valid ObjectId.');
      }

      const doc = await AuditModel.findById(id).lean();
      if (!doc) {
        throw new AppError(404, 'AUDIT_NOT_FOUND', 'Audit record not found.');
      }

      res.json(toAuditRecord(doc));
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', async (req, res, next) => {
    try {
      const { id } = req.params;
      if (!mongoose.isValidObjectId(id)) {
        throw new AppError(400, 'INVALID_ID', 'Audit ID is not a valid ObjectId.');
      }

      const deleted = await AuditModel.findByIdAndDelete(id).lean();
      if (!deleted) {
        throw new AppError(404, 'AUDIT_NOT_FOUND', 'Audit record not found.');
      }

      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
