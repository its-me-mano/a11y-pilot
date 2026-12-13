import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SourceType } from '@a11y-pilot/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { deleteAuditById, getScoreTrend, getTrackedUrls, listAudits } from '../api/client';
import { ScoreBadge } from '../components/ScoreBadge';
import { ScoreTrendChart } from '../components/ScoreTrendChart';
import styles from './HistoryPage.module.css';

export function HistoryPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [sourceType, setSourceType] = useState<SourceType | ''>('');
  const [selectedUrl, setSelectedUrl] = useState('');
  const [liveStatus, setLiveStatus] = useState('');

  const auditsQuery = useQuery({
    queryKey: ['audits', page, sourceType],
    queryFn: () => listAudits({ page, limit: 10, sourceType }),
  });

  const urlsQuery = useQuery({
    queryKey: ['trackedUrls'],
    queryFn: getTrackedUrls,
  });

  useEffect(() => {
    const urls = urlsQuery.data?.urls ?? [];
    if (urls.length > 0 && !selectedUrl) {
      setSelectedUrl(urls[0]);
    } else if (urls.length > 0 && selectedUrl && !urls.includes(selectedUrl)) {
      setSelectedUrl(urls[0]);
    } else if (urls.length === 0 && selectedUrl) {
      setSelectedUrl('');
    }
  }, [urlsQuery.data, selectedUrl]);

  const trendQuery = useQuery({
    queryKey: ['scoreTrend', selectedUrl],
    queryFn: () => getScoreTrend(selectedUrl),
    enabled: Boolean(selectedUrl),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteAuditById,
    onSuccess: () => {
      setLiveStatus('Audit deleted from history.');
      void queryClient.invalidateQueries({ queryKey: ['audits'] });
      void queryClient.invalidateQueries({ queryKey: ['trackedUrls'] });
      void queryClient.invalidateQueries({ queryKey: ['scoreTrend'] });
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to delete audit.';
      setLiveStatus(`Delete failed: ${msg}`);
    },
  });

  const trackedUrls = urlsQuery.data?.urls ?? [];
  const items = auditsQuery.data?.items ?? [];
  const pagination = auditsQuery.data?.pagination;

  return (
    <div className={styles.page}>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveStatus}
      </div>

      <div className={styles.headerRow}>
        <div>
          <h1 className={styles.title}>Audit History &amp; Score Trends</h1>
          <p className={styles.subtitle}>
            Review saved accessibility audits, filter by source, and monitor URL scores over time.
          </p>
        </div>

        <div className={styles.filterGroup}>
          <label htmlFor="source-filter" className={styles.filterLabel}>
            Filter by source
          </label>
          <select
            id="source-filter"
            className={styles.select}
            value={sourceType}
            onChange={(e) => {
              setSourceType(e.target.value as SourceType | '');
              setPage(1);
            }}
          >
            <option value="">All sources</option>
            <option value="url">URL</option>
            <option value="html">HTML</option>
            <option value="jsx">React (JSX)</option>
          </select>
        </div>
      </div>

      {trackedUrls.length > 0 ? (
        <section className={styles.trendSection} aria-labelledby="url-trends-heading">
          <div className={styles.trendControls}>
            <h2 id="url-trends-heading" className="sr-only">
              Score trend per audited URL
            </h2>
            <label htmlFor="trend-url-select" className={styles.filterLabel}>
              Track score trend for URL:
            </label>
            <select
              id="trend-url-select"
              className={styles.select}
              value={selectedUrl}
              onChange={(e) => setSelectedUrl(e.target.value)}
            >
              {trackedUrls.map((url) => (
                <option key={url} value={url}>
                  {url}
                </option>
              ))}
            </select>
          </div>

          {trendQuery.data ? (
            <ScoreTrendChart url={trendQuery.data.url} points={trendQuery.data.points} />
          ) : null}
        </section>
      ) : null}

      {auditsQuery.isError ? (
        <div className={styles.errorBox} role="alert">
          Unable to load audit history. Ensure the API server and MongoDB are running.
        </div>
      ) : null}

      <section className={styles.tableCard} aria-label="Saved audits list">
        {auditsQuery.isLoading ? (
          <div className={styles.emptyState}>Loading saved audits...</div>
        ) : items.length === 0 ? (
          <div className={styles.emptyState}>
            <p>No audits found matching your filter.</p>
            <Link to="/">Run your first accessibility audit</Link>
          </div>
        ) : (
          <>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Audit</th>
                  <th scope="col">Source</th>
                  <th scope="col">Score</th>
                  <th scope="col">Issues</th>
                  <th scope="col">Date</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <Link to={`/audits/${item.id}`} className={styles.auditLink}>
                        {item.label}
                      </Link>
                      {item.sourceUrl ? (
                        <span className={styles.subUrl}>{item.sourceUrl}</span>
                      ) : null}
                    </td>
                    <td>
                      <span className={styles.sourcePill}>{item.sourceType.toUpperCase()}</span>
                    </td>
                    <td>
                      <ScoreBadge score={item.score} />
                    </td>
                    <td>
                      {item.summary.total} ({item.summary.critical} crit, {item.summary.serious}{' '}
                      ser)
                    </td>
                    <td>
                      <time dateTime={item.createdAt}>
                        {new Date(item.createdAt).toLocaleString()}
                      </time>
                    </td>
                    <td>
                      <div className={styles.rowActions}>
                        <Link to={`/audits/${item.id}`} className={styles.viewLink}>
                          View
                        </Link>
                        <button
                          type="button"
                          className={styles.deleteButton}
                          disabled={deleteMutation.isPending}
                          aria-label={`Delete audit ${item.label}`}
                          onClick={() => deleteMutation.mutate(item.id)}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {pagination ? (
              <div className={styles.pagination}>
                <span>
                  Page {pagination.page} of {Math.max(1, pagination.totalPages)} ({pagination.total}{' '}
                  total)
                </span>
                <div className={styles.pageButtons}>
                  <button
                    type="button"
                    className={styles.pageButton}
                    disabled={pagination.page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className={styles.pageButton}
                    disabled={pagination.page >= pagination.totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}
