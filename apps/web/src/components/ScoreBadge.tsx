import styles from './ScoreBadge.module.css';

interface ScoreBadgeProps {
  score: number;
  size?: 'default' | 'large';
}

export function getScoreTier(score: number): { label: string; className: string } {
  if (score >= 90) return { label: 'Strong', className: styles.good };
  if (score >= 60) return { label: 'Needs work', className: styles.warn };
  return { label: 'Critical', className: styles.poor };
}

export function ScoreBadge({ score, size = 'default' }: ScoreBadgeProps) {
  const tier = getScoreTier(score);
  return (
    <span
      className={`${styles.badge} ${tier.className} ${size === 'large' ? styles.large : ''}`}
      aria-label={`Accessibility score ${score} out of 100 (${tier.label})`}
    >
      <span>{score}/100</span>
      <span className={styles.label}>{tier.label}</span>
    </span>
  );
}
