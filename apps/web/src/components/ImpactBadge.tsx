import type { ImpactLevel } from '@a11y-pilot/shared';
import styles from './ImpactBadge.module.css';

interface ImpactBadgeProps {
  impact: ImpactLevel;
  count?: number;
}

const IMPACT_CLASS: Record<ImpactLevel, string> = {
  critical: styles.critical,
  serious: styles.serious,
  moderate: styles.moderate,
  minor: styles.minor,
};

export function ImpactBadge({ impact, count }: ImpactBadgeProps) {
  return (
    <span className={`${styles.badge} ${IMPACT_CLASS[impact]}`}>
      <span>{impact}</span>
      {count !== undefined ? <span>({count})</span> : null}
    </span>
  );
}
