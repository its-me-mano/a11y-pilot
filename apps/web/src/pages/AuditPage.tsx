import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CreateAuditRequestSchema, type AuditRecord, type SourceType } from '@a11y-pilot/shared';
import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { createAudit } from '../api/client';
import { AuditResultsView } from '../components/AuditResultsView';
import styles from './AuditPage.module.css';

interface TabConfig {
  id: SourceType;
  label: string;
  inputLabel: string;
  hint: string;
  placeholder: string;
  sample: string;
  sampleLabel: string;
}

const TABS: readonly TabConfig[] = [
  {
    id: 'html',
    label: 'HTML Snippet',
    inputLabel: 'HTML markup to audit',
    hint: 'Paste either a full HTML document or a component fragment.',
    placeholder: '<html>\n  <body>\n    <img src="hero.png" />\n  </body>\n</html>',
    sample: `<!DOCTYPE html>
<html>
  <head></head>
  <body>
    <h1>Product Launch</h1>
    <h3>Newsletter Signup</h3>
    <img src="launch-banner.png" />
    <p style="color: #aaaaaa; background-color: #ffffff">Limited time early access.</p>
    <form>
      <input type="email" name="email" />
      <button type="submit"></button>
    </form>
    <a href="/pricing"></a>
  </body>
</html>`,
    sampleLabel: 'Landing Page HTML',
  },
  {
    id: 'jsx',
    label: 'React (JSX)',
    inputLabel: 'React component (JSX / TSX)',
    hint: 'Self-contained React component or bare JSX element. Rendered to static HTML in an isolated sandbox.',
    placeholder: 'export default function Card() {\n  return <button><svg /></button>;\n}',
    sample: `export default function ProfileCard() {
  return (
    <section>
      <h1>Alex Rivera</h1>
      <h3>Account Settings</h3>
      <img src="avatar-profile.png" />
      <p style={{ color: '#bbbbbb', backgroundColor: '#ffffff' }}>
        Manage your notification preferences.
      </p>
      <input type="text" name="displayName" />
      <button type="button">
        <span aria-hidden="true">*</span>
      </button>
      <a href="/docs"></a>
    </section>
  );
}`,
    sampleLabel: 'ProfileCard.tsx',
  },
  {
    id: 'url',
    label: 'Public URL',
    inputLabel: 'Public http:// or https:// URL',
    hint: 'Private/local network addresses are blocked automatically for SSRF safety.',
    placeholder: 'https://example.com',
    sample: 'https://example.com',
    sampleLabel: 'Example Homepage',
  },
] as const;

export function AuditPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<SourceType>('html');
  const [inputsByTab, setInputsByTab] = useState<Record<SourceType, string>>({
    html: '',
    jsx: '',
    url: '',
  });
  const [label, setLabel] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [liveMessage, setLiveMessage] = useState('');
  const [latestAudit, setLatestAudit] = useState<AuditRecord | null>(null);

  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const currentTab = TABS.find((t) => t.id === activeTab) ?? TABS[0];

  const mutation = useMutation({
    mutationFn: createAudit,
    onMutate: () => {
      setValidationError(null);
      setLiveMessage('Running accessibility audit...');
    },
    onSuccess: (audit) => {
      setLatestAudit(audit);
      setLiveMessage(
        `Audit complete. Score ${audit.score} out of 100 with ${audit.summary.total} accessibility issue${audit.summary.total === 1 ? '' : 's'} found.`,
      );
      void queryClient.invalidateQueries({ queryKey: ['audits'] });
      void queryClient.invalidateQueries({ queryKey: ['trackedUrls'] });
      void queryClient.invalidateQueries({ queryKey: ['scoreTrend'] });
    },
    onError: (err) => {
      const message = err instanceof Error ? err.message : 'Failed to run accessibility audit.';
      setValidationError(message);
      setLiveMessage(`Audit failed: ${message}`);
    },
  });

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % TABS.length;
    if (event.key === 'ArrowLeft') nextIndex = (index - 1 + TABS.length) % TABS.length;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = TABS.length - 1;

    if (nextIndex !== null) {
      event.preventDefault();
      const targetTab = TABS[nextIndex];
      setActiveTab(targetTab.id);
      setValidationError(null);
      tabRefs.current[nextIndex]?.focus();
    }
  }

  function handleLoadSample() {
    setInputsByTab((prev) => ({ ...prev, [activeTab]: currentTab.sample }));
    setLabel(currentTab.sampleLabel);
    setValidationError(null);
    setLiveMessage(`Loaded sample ${currentTab.label} input.`);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const payload = {
      sourceType: activeTab,
      input: inputsByTab[activeTab],
      ...(label.trim() ? { label: label.trim() } : {}),
    };

    const parsed = CreateAuditRequestSchema.safeParse(payload);
    if (!parsed.success) {
      const msg = parsed.error.issues[0]?.message ?? 'Please check your input.';
      setValidationError(msg);
      setLiveMessage(`Validation error: ${msg}`);
      return;
    }

    mutation.mutate(parsed.data);
  }

  return (
    <div className={styles.page}>
      <div className={styles.hero}>
        <h1 className={styles.title}>Audit &amp; Fix Accessibility Issues</h1>
        <p className={styles.subtitle}>
          Paste an HTML snippet, a React (JSX) component, or a public URL. A11y Pilot audits it
          against WCAG 2.x rules with axe-core, explains every issue in plain words, and proposes a
          diffed code fix.
        </p>
      </div>

      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveMessage}
      </div>

      <section className={styles.formCard} aria-label="Audit input form">
        <div className={styles.tabList} role="tablist" aria-label="Audit input source type">
          {TABS.map((tab, index) => {
            const isSelected = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[index] = el;
                }}
                id={`tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls={`panel-${tab.id}`}
                tabIndex={isSelected ? 0 : -1}
                className={`${styles.tab} ${isSelected ? styles.tabSelected : ''}`}
                onClick={() => {
                  setActiveTab(tab.id);
                  setValidationError(null);
                }}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <form
          id={`panel-${currentTab.id}`}
          role="tabpanel"
          aria-labelledby={`tab-${currentTab.id}`}
          className={styles.formBody}
          onSubmit={handleSubmit}
          noValidate
        >
          <div className={styles.field}>
            <label htmlFor="audit-label-input" className={styles.label}>
              Audit label (optional)
            </label>
            <input
              id="audit-label-input"
              type="text"
              maxLength={120}
              className={styles.input}
              placeholder="e.g. Checkout Form or Marketing Homepage"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </div>

          <div className={styles.field}>
            <div className={styles.labelRow}>
              <label htmlFor="audit-source-input" className={styles.label}>
                {currentTab.inputLabel}
              </label>
              <button type="button" className={styles.sampleButton} onClick={handleLoadSample}>
                Load sample {currentTab.label}
              </button>
            </div>
            <p id="audit-input-hint" className={styles.hint}>
              {currentTab.hint}
            </p>

            {activeTab === 'url' ? (
              <input
                id="audit-source-input"
                type="url"
                className={`${styles.input} ${validationError ? styles.inputError : ''}`}
                placeholder={currentTab.placeholder}
                aria-describedby="audit-input-hint"
                aria-invalid={Boolean(validationError)}
                value={inputsByTab.url}
                onChange={(e) => setInputsByTab((prev) => ({ ...prev, url: e.target.value }))}
              />
            ) : (
              <textarea
                id="audit-source-input"
                className={`${styles.textarea} ${validationError ? styles.inputError : ''}`}
                placeholder={currentTab.placeholder}
                aria-describedby="audit-input-hint"
                aria-invalid={Boolean(validationError)}
                value={inputsByTab[activeTab]}
                onChange={(e) =>
                  setInputsByTab((prev) => ({ ...prev, [activeTab]: e.target.value }))
                }
              />
            )}
          </div>

          {validationError ? (
            <div className={styles.errorBox} role="alert">
              {validationError}
            </div>
          ) : null}

          <div className={styles.actionsRow}>
            <button
              type="submit"
              className={styles.submitButton}
              disabled={mutation.isPending}
              aria-busy={mutation.isPending}
            >
              {mutation.isPending ? 'Auditing...' : 'Run Accessibility Audit'}
            </button>
            <button
              type="button"
              className={styles.clearButton}
              onClick={() => {
                setInputsByTab((prev) => ({ ...prev, [activeTab]: '' }));
                setLabel('');
                setValidationError(null);
              }}
            >
              Clear
            </button>
            {mutation.isPending ? (
              <span className={styles.statusText}>Analyzing DOM with axe-core...</span>
            ) : null}
          </div>
        </form>
      </section>

      {latestAudit ? <AuditResultsView audit={latestAudit} showDetailLink /> : null}
    </div>
  );
}
