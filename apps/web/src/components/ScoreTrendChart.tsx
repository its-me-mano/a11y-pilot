import { useState } from 'react';
import type { ScoreTrendPoint } from '@a11y-pilot/shared';
import styles from './ScoreTrendChart.module.css';

interface ScoreTrendChartProps {
  url: string;
  points: ScoreTrendPoint[];
}

const CHART_WIDTH = 640;
const CHART_HEIGHT = 220;
const PADDING = { top: 20, right: 24, bottom: 38, left: 44 };

export function ScoreTrendChart({ url, points }: ScoreTrendChartProps) {
  const [showTable, setShowTable] = useState(false);

  if (points.length === 0) {
    return (
      <section className={styles.card} aria-label="Score trend chart">
        <p className={styles.empty}>No historical runs found for {url}.</p>
      </section>
    );
  }

  const plotWidth = CHART_WIDTH - PADDING.left - PADDING.right;
  const plotHeight = CHART_HEIGHT - PADDING.top - PADDING.bottom;

  const coords = points.map((pt, idx) => {
    const xRatio = points.length === 1 ? 0.5 : idx / (points.length - 1);
    const x = PADDING.left + xRatio * plotWidth;
    const y = PADDING.top + ((100 - pt.score) / 100) * plotHeight;
    return { ...pt, x, y };
  });

  const polylinePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const yTicks = [0, 25, 50, 75, 100];
  const latest = points[points.length - 1];
  const first = points[0];
  const delta = latest.score - first.score;
  const deltaLabel = delta > 0 ? `+${delta}` : `${delta}`;

  const chartDescription = `Accessibility score trend for ${url} across ${points.length} audit run${points.length === 1 ? '' : 's'}. First score: ${first.score}, latest score: ${latest.score} (${deltaLabel} change).`;

  return (
    <section className={styles.card} aria-labelledby="trend-chart-heading">
      <div className={styles.header}>
        <div>
          <h3 id="trend-chart-heading" className={styles.heading}>
            Score Trend ({points.length} run{points.length === 1 ? '' : 's'})
          </h3>
          <div className={styles.urlText}>{url}</div>
        </div>
        <button
          type="button"
          className={styles.toggleButton}
          aria-expanded={showTable}
          onClick={() => setShowTable((prev) => !prev)}
        >
          {showTable ? 'Hide data table' : 'Show data table'}
        </button>
      </div>

      <div className={styles.svgWrap}>
        <svg
          className={styles.svg}
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          role="img"
          aria-label={chartDescription}
        >
          <title>Accessibility Score Trend for {url}</title>
          <desc>{chartDescription}</desc>

          {yTicks.map((tick) => {
            const y = PADDING.top + ((100 - tick) / 100) * plotHeight;
            return (
              <g key={tick}>
                <line
                  x1={PADDING.left}
                  y1={y}
                  x2={CHART_WIDTH - PADDING.right}
                  y2={y}
                  stroke="#cbd5e1"
                  strokeDasharray={tick === 0 ? undefined : '4 4'}
                />
                <text x={PADDING.left - 8} y={y + 4} textAnchor="end" fontSize="11" fill="#475569">
                  {tick}
                </text>
              </g>
            );
          })}

          {coords.length > 1 ? (
            <polyline
              fill="none"
              stroke="#1d4ed8"
              strokeWidth="3"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={polylinePoints}
            />
          ) : null}

          {coords.map((pt, idx) => {
            const shortDate = new Date(pt.createdAt).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
            });
            const showXLabel =
              coords.length <= 6 || idx === 0 || idx === coords.length - 1 || idx % 2 === 0;
            return (
              <g key={pt.id}>
                <circle cx={pt.x} cy={pt.y} r="5" fill="#1d4ed8" stroke="#ffffff" strokeWidth="2">
                  <title>{`${shortDate}: score ${pt.score}/100 (${pt.totalIssues} issues)`}</title>
                </circle>
                <text
                  x={pt.x}
                  y={pt.y - 10}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="700"
                  fill="#0f172a"
                >
                  {pt.score}
                </text>
                {showXLabel ? (
                  <text
                    x={pt.x}
                    y={CHART_HEIGHT - 10}
                    textAnchor="middle"
                    fontSize="11"
                    fill="#475569"
                  >
                    {shortDate}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
      </div>

      {showTable ? (
        <table className={styles.dataTable}>
          <caption className="sr-only">Historical audit scores for {url}</caption>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Score</th>
              <th scope="col">Total issues</th>
            </tr>
          </thead>
          <tbody>
            {points.map((pt) => (
              <tr key={pt.id}>
                <td>{new Date(pt.createdAt).toLocaleString()}</td>
                <td>{pt.score}/100</td>
                <td>{pt.totalIssues}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </section>
  );
}
