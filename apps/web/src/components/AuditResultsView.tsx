import {
  IMPACT_ORDER,
  type AuditIssue,
  type AuditRecord,
  type ImpactLevel,
} from '@a11y-pilot/shared';
import { Link } from 'react-router-dom';
import { CodeDiffViewer } from './CodeDiffViewer';
import { ImpactBadge } from './ImpactBadge';
import { ScoreBadge } from './ScoreBadge';
import styles from './AuditResultsView.module.css';

interface AuditResultsViewProps {
  audit: AuditRecord;
  showDetailLink?: boolean;
}

function groupByImpact(issues: readonly AuditIssue[]): Map<ImpactLevel, AuditIssue[]> {
  const map = new Map<ImpactLevel, AuditIssue[]>();
  for (const level of IMPACT_ORDER) {
    map.set(level, []);
  }
  for (const issue of issues) {
    map.get(issue.impact)?.push(issue);
  }
  return map;
}

const PROVIDER_LABELS: Record<AuditRecord['aiProvider'], string> = {
  'rule-based': 'Rule-based engine',
  openai: 'OpenAI',
  gemini: 'Gemini',
};

export function AuditResultsView({ audit, showDetailLink = false }: AuditResultsViewProps) {
  const grouped = groupByImpact(audit.issues);
  const formattedDate = new Date(audit.createdAt).toLocaleString();

  return (
    <div className={styles.container}>
      <section className={styles.summaryCard} aria-labelledby="audit-summary-heading">
        <div className={styles.summaryLeft}>
          <h2 id="audit-summary-heading" className={styles.summaryTitle}>
            {audit.label}
          </h2>
          <div className={styles.metaRow}>
            <span className={styles.pill}>{audit.sourceType.toUpperCase()}</span>
            <span className={styles.pill}>
              {PROVIDER_LABELS[audit.aiProvider]}
              {audit.aiFallbackUsed ? ' (fallback)' : ''}
            </span>
            <span>{audit.summary.total} issues found</span>
            <time dateTime={audit.createdAt}>{formattedDate}</time>
            {showDetailLink ? <Link to={`/audits/${audit.id}`}>Open permalink</Link> : null}
          </div>
          <div className={styles.impactSummary} aria-label="Issue counts by impact">
            {IMPACT_ORDER.map((level) => (
              <ImpactBadge key={level} impact={level} count={audit.summary[level]} />
            ))}
          </div>
        </div>

        <ScoreBadge score={audit.score} size="large" />
      </section>

      {audit.issues.length === 0 ? (
        <div className={styles.cleanBanner} role="status">
          No automated WCAG 2.x violations were detected. Remember to also verify keyboard focus
          order, screen reader announcements, and visual contrast manually.
        </div>
      ) : (
        <section aria-labelledby="issues-heading">
          <h2 id="issues-heading" className="sr-only">
            Detected Accessibility Issues
          </h2>
          <div className={styles.container}>
            {IMPACT_ORDER.map((level) => {
              const items = grouped.get(level) ?? [];
              if (items.length === 0) return null;

              return (
                <div key={level} className={styles.groupSection}>
                  <h3 className={styles.groupHeading}>
                    <ImpactBadge impact={level} count={items.length} />
                    <span>{level.charAt(0).toUpperCase() + level.slice(1)} impact issues</span>
                  </h3>

                  <ul className={styles.issueList}>
                    {items.map((issue, idx) => (
                      <li
                        key={`${issue.ruleId}-${issue.selector}-${idx}`}
                        className={styles.issueCard}
                      >
                        <div className={styles.issueHeader}>
                          <div className={styles.issueTitleGroup}>
                            <h4 className={styles.ruleTitle}>{issue.help}</h4>
                            <span className={styles.ruleId}>Rule: {issue.ruleId}</span>
                          </div>
                          <div className={styles.wcagList} aria-label="WCAG criteria">
                            {issue.wcagCriteria.map((criterion) => (
                              <span key={criterion} className={styles.wcagTag}>
                                {criterion}
                              </span>
                            ))}
                          </div>
                        </div>

                        <div className={styles.selectorLine}>
                          Selector: <code>{issue.selector}</code>
                        </div>

                        <pre className={styles.snippetBox}>
                          <code>{issue.htmlSnippet}</code>
                        </pre>

                        <div className={styles.detailGrid}>
                          <div className={styles.detailBlock}>
                            <h5 className={styles.detailLabel}>Why it matters</h5>
                            <p className={styles.detailText}>{issue.explanation}</p>
                          </div>
                          <div className={styles.detailBlock}>
                            <h5 className={styles.detailLabel}>Suggested fix</h5>
                            <p className={styles.detailText}>{issue.suggestedFix}</p>
                          </div>
                        </div>

                        <div className={styles.issueFooter}>
                          <a href={issue.helpUrl} target="_blank" rel="noopener noreferrer">
                            Read WCAG &amp; axe documentation for {issue.ruleId}
                          </a>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <CodeDiffViewer originalCode={audit.originalCode} fixedCode={audit.fixedCode} />
    </div>
  );
}
