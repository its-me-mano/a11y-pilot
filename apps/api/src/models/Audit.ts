import mongoose, { Schema, type HydratedDocument, type Model } from 'mongoose';
import type {
  AiProviderName,
  AuditIssue,
  AuditListItem,
  AuditRecord,
  AuditSummary,
  SourceType,
} from '@a11y-pilot/shared';

export interface AuditDocumentFields {
  sourceType: SourceType;
  sourceUrl: string | null;
  label: string;
  originalCode: string;
  renderedHtml: string;
  fixedCode: string;
  score: number;
  summary: AuditSummary;
  issues: AuditIssue[];
  aiProvider: AiProviderName;
  aiFallbackUsed: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type AuditDocument = HydratedDocument<AuditDocumentFields>;

const AuditIssueSubSchema = new Schema<AuditIssue>(
  {
    ruleId: { type: String, required: true },
    impact: {
      type: String,
      enum: ['critical', 'serious', 'moderate', 'minor'],
      required: true,
    },
    wcagCriteria: { type: [String], default: [] },
    help: { type: String, required: true },
    helpUrl: { type: String, required: true },
    selector: { type: String, required: true },
    htmlSnippet: { type: String, required: true },
    explanation: { type: String, required: true },
    suggestedFix: { type: String, required: true },
  },
  { _id: false },
);

const AuditSummarySubSchema = new Schema<AuditSummary>(
  {
    critical: { type: Number, required: true, min: 0 },
    serious: { type: Number, required: true, min: 0 },
    moderate: { type: Number, required: true, min: 0 },
    minor: { type: Number, required: true, min: 0 },
    total: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const AuditSchema = new Schema<AuditDocumentFields>(
  {
    sourceType: {
      type: String,
      enum: ['url', 'html', 'jsx'],
      required: true,
      index: true,
    },
    sourceUrl: {
      type: String,
      default: null,
    },
    label: {
      type: String,
      required: true,
      trim: true,
    },
    originalCode: {
      type: String,
      required: true,
    },
    renderedHtml: {
      type: String,
      required: true,
    },
    fixedCode: {
      type: String,
      required: true,
    },
    score: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
    summary: {
      type: AuditSummarySubSchema,
      required: true,
    },
    issues: {
      type: [AuditIssueSubSchema],
      default: [],
    },
    aiProvider: {
      type: String,
      enum: ['rule-based', 'openai', 'gemini'],
      required: true,
    },
    aiFallbackUsed: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  },
);

AuditSchema.index({ createdAt: -1 });
AuditSchema.index({ sourceType: 1, createdAt: -1 });
AuditSchema.index({ sourceUrl: 1, createdAt: 1 });

export const AuditModel: Model<AuditDocumentFields> =
  (mongoose.models.Audit as Model<AuditDocumentFields> | undefined) ??
  mongoose.model<AuditDocumentFields>('Audit', AuditSchema);

export function toAuditRecord(
  doc: AuditDocumentFields & { _id: mongoose.Types.ObjectId },
): AuditRecord {
  return {
    id: doc._id.toString(),
    sourceType: doc.sourceType,
    sourceUrl: doc.sourceUrl,
    label: doc.label,
    originalCode: doc.originalCode,
    renderedHtml: doc.renderedHtml,
    fixedCode: doc.fixedCode,
    score: doc.score,
    summary: {
      critical: doc.summary.critical,
      serious: doc.summary.serious,
      moderate: doc.summary.moderate,
      minor: doc.summary.minor,
      total: doc.summary.total,
    },
    issues: doc.issues.map((issue) => ({
      ruleId: issue.ruleId,
      impact: issue.impact,
      wcagCriteria: [...issue.wcagCriteria],
      help: issue.help,
      helpUrl: issue.helpUrl,
      selector: issue.selector,
      htmlSnippet: issue.htmlSnippet,
      explanation: issue.explanation,
      suggestedFix: issue.suggestedFix,
    })),
    aiProvider: doc.aiProvider,
    aiFallbackUsed: doc.aiFallbackUsed,
    createdAt: doc.createdAt.toISOString(),
  };
}

export function toAuditListItem(
  doc: Pick<
    AuditDocumentFields,
    'sourceType' | 'sourceUrl' | 'label' | 'score' | 'summary' | 'aiProvider' | 'createdAt'
  > & { _id: mongoose.Types.ObjectId },
): AuditListItem {
  return {
    id: doc._id.toString(),
    sourceType: doc.sourceType,
    sourceUrl: doc.sourceUrl,
    label: doc.label,
    score: doc.score,
    summary: {
      critical: doc.summary.critical,
      serious: doc.summary.serious,
      moderate: doc.summary.moderate,
      minor: doc.summary.minor,
      total: doc.summary.total,
    },
    aiProvider: doc.aiProvider,
    createdAt: doc.createdAt.toISOString(),
  };
}
