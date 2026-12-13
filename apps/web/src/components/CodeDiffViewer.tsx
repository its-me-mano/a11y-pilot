import { useMemo, useState } from 'react';
import { computeLineDiff, type DiffLine } from '@a11y-pilot/shared';
import styles from './CodeDiffViewer.module.css';

interface CodeDiffViewerProps {
  originalCode: string;
  fixedCode: string;
}

type ViewMode = 'split' | 'unified' | 'fixed';

interface SplitRow {
  left: DiffLine | null;
  right: DiffLine | null;
}

function buildSplitRows(diff: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let idx = 0;

  while (idx < diff.length) {
    const line = diff[idx];
    if (line.type === 'unchanged') {
      rows.push({ left: line, right: line });
      idx += 1;
      continue;
    }

    const removed: DiffLine[] = [];
    const added: DiffLine[] = [];

    while (idx < diff.length && diff[idx].type === 'removed') {
      removed.push(diff[idx]);
      idx += 1;
    }
    while (idx < diff.length && diff[idx].type === 'added') {
      added.push(diff[idx]);
      idx += 1;
    }

    const pairCount = Math.max(removed.length, added.length);
    for (let k = 0; k < pairCount; k += 1) {
      rows.push({
        left: removed[k] ?? null,
        right: added[k] ?? null,
      });
    }
  }

  return rows;
}

export function CodeDiffViewer({ originalCode, fixedCode }: CodeDiffViewerProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [copyStatus, setCopyStatus] = useState<string>('');

  const diffLines = useMemo(
    () => computeLineDiff(originalCode, fixedCode),
    [originalCode, fixedCode],
  );

  const splitRows = useMemo(() => buildSplitRows(diffLines), [diffLines]);

  const { addedCount, removedCount } = useMemo(() => {
    let added = 0;
    let removed = 0;
    for (const line of diffLines) {
      if (line.type === 'added') added += 1;
      if (line.type === 'removed') removed += 1;
    }
    return { addedCount: added, removedCount: removed };
  }, [diffLines]);

  const hasChanges = originalCode !== fixedCode;

  async function handleCopyFixed() {
    try {
      await navigator.clipboard.writeText(fixedCode);
      setCopyStatus('Fixed code copied to clipboard.');
    } catch {
      setCopyStatus('Unable to access clipboard.');
    }
    setTimeout(() => setCopyStatus(''), 3000);
  }

  return (
    <section className={styles.panel} aria-labelledby="fixed-code-heading">
      <div className={styles.toolbar}>
        <div className={styles.titleGroup}>
          <h3 id="fixed-code-heading" className={styles.title}>
            Proposed Fixed Code
          </h3>
          <span className={styles.stats}>
            {hasChanges
              ? `+${addedCount} added, -${removedCount} removed`
              : 'No automated code changes needed'}
          </span>
        </div>

        <div className={styles.actions}>
          <div className={styles.modeGroup} role="group" aria-label="Diff display mode">
            <button
              type="button"
              className={`${styles.modeButton} ${viewMode === 'split' ? styles.modeButtonActive : ''}`}
              aria-pressed={viewMode === 'split'}
              onClick={() => setViewMode('split')}
            >
              Side-by-side
            </button>
            <button
              type="button"
              className={`${styles.modeButton} ${viewMode === 'unified' ? styles.modeButtonActive : ''}`}
              aria-pressed={viewMode === 'unified'}
              onClick={() => setViewMode('unified')}
            >
              Unified
            </button>
            <button
              type="button"
              className={`${styles.modeButton} ${viewMode === 'fixed' ? styles.modeButtonActive : ''}`}
              aria-pressed={viewMode === 'fixed'}
              onClick={() => setViewMode('fixed')}
            >
              Fixed only
            </button>
          </div>

          <button type="button" className={styles.copyButton} onClick={handleCopyFixed}>
            Copy fixed code
          </button>
        </div>
      </div>

      <div className="sr-only" role="status" aria-live="polite">
        {copyStatus}
      </div>

      {!hasChanges && viewMode !== 'fixed' ? (
        <p className={styles.noChanges}>
          No automated source changes were generated for this input. Switch to &ldquo;Fixed
          only&rdquo; to inspect or copy the source code.
        </p>
      ) : null}

      <div className={styles.codeContainer}>
        {viewMode === 'fixed' ? (
          <pre className={styles.fixedOnlyPre}>
            <code>{fixedCode}</code>
          </pre>
        ) : viewMode === 'unified' ? (
          <table className={styles.unifiedTable} aria-label="Unified code diff">
            <thead className="sr-only">
              <tr>
                <th scope="col">Original line</th>
                <th scope="col">Fixed line</th>
                <th scope="col">Change</th>
                <th scope="col">Code</th>
              </tr>
            </thead>
            <tbody>
              {diffLines.map((line, index) => {
                const rowClass =
                  line.type === 'added'
                    ? styles.rowAdded
                    : line.type === 'removed'
                      ? styles.rowRemoved
                      : '';
                const marker = line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' ';
                return (
                  <tr key={index} className={rowClass}>
                    <td className={styles.lineNum}>{line.oldLineNumber ?? ''}</td>
                    <td className={styles.lineNum}>{line.newLineNumber ?? ''}</td>
                    <td className={styles.marker} aria-label={line.type}>
                      {marker}
                    </td>
                    <td className={styles.codeCell}>
                      <code>{line.content}</code>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className={styles.splitGrid}>
            <div className={styles.splitPane}>
              <div className={styles.paneHeader}>Original</div>
              <table className={styles.unifiedTable} aria-label="Original code">
                <thead className="sr-only">
                  <tr>
                    <th scope="col">Line</th>
                    <th scope="col">Change</th>
                    <th scope="col">Code</th>
                  </tr>
                </thead>
                <tbody>
                  {splitRows.map((row, index) => {
                    const left = row.left;
                    return (
                      <tr key={index} className={left?.type === 'removed' ? styles.rowRemoved : ''}>
                        <td className={styles.lineNum}>{left?.oldLineNumber ?? ''}</td>
                        <td className={styles.marker}>{left?.type === 'removed' ? '-' : ' '}</td>
                        <td className={styles.codeCell}>
                          <code>{left?.content ?? ''}</code>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className={styles.splitPane}>
              <div className={styles.paneHeader}>Fixed</div>
              <table className={styles.unifiedTable} aria-label="Proposed fixed code">
                <thead className="sr-only">
                  <tr>
                    <th scope="col">Line</th>
                    <th scope="col">Change</th>
                    <th scope="col">Code</th>
                  </tr>
                </thead>
                <tbody>
                  {splitRows.map((row, index) => {
                    const right = row.right;
                    return (
                      <tr key={index} className={right?.type === 'added' ? styles.rowAdded : ''}>
                        <td className={styles.lineNum}>{right?.newLineNumber ?? ''}</td>
                        <td className={styles.marker}>{right?.type === 'added' ? '+' : ' '}</td>
                        <td className={styles.codeCell}>
                          <code>{right?.content ?? ''}</code>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
