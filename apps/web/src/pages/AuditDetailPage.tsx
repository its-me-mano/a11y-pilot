import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { deleteAuditById, getAuditById, getScoreTrend } from '../api/client';
import { AuditResultsView } from '../components/AuditResultsView';
import { ScoreTrendChart } from '../components/ScoreTrendChart';
import styles from './AuditDetailPage.module.css';

export function AuditDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const auditQuery = useQuery({
    queryKey: ['audit', id],
    queryFn: () => getAuditById(id),
    enabled: Boolean(id),
  });

  const sourceUrl = auditQuery.data?.sourceUrl ?? '';
  const trendQuery = useQuery({
    queryKey: ['scoreTrend', sourceUrl],
    queryFn: () => getScoreTrend(sourceUrl),
    enabled: Boolean(sourceUrl),
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteAuditById(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['audits'] });
      void queryClient.invalidateQueries({ queryKey: ['trackedUrls'] });
      navigate('/history');
    },
  });

  if (auditQuery.isLoading) {
    return (
      <div className={styles.stateBox} role="status">
        Loading audit details...
      </div>
    );
  }

  if (auditQuery.isError || !auditQuery.data) {
    return (
      <div className={styles.page}>
        <div className={styles.errorBox} role="alert">
          Audit not found or could not be loaded.
        </div>
        <Link to="/history" className={styles.backLink}>
          Back to Audit History
        </Link>
      </div>
    );
  }

  const audit = auditQuery.data;

  return (
    <div className={styles.page}>
      <div className={styles.topBar}>
        <Link to="/history" className={styles.backLink}>
          &larr; Back to History
        </Link>
        <button
          type="button"
          className={styles.deleteButton}
          disabled={deleteMutation.isPending}
          onClick={() => deleteMutation.mutate()}
        >
          {deleteMutation.isPending ? 'Deleting...' : 'Delete Audit'}
        </button>
      </div>

      <h1 className={styles.title}>Audit Report: {audit.label}</h1>

      {trendQuery.data && trendQuery.data.points.length > 0 ? (
        <ScoreTrendChart url={trendQuery.data.url} points={trendQuery.data.points} />
      ) : null}

      <AuditResultsView audit={audit} />
    </div>
  );
}
