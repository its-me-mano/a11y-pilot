import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AuditRecord, PaginatedAuditsResponse, ScoreTrendResponse } from '@a11y-pilot/shared';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './App';
import { ScoreTrendChart } from './components/ScoreTrendChart';

const SAMPLE_AUDIT: AuditRecord = {
  id: '507f1f77bcf86cd799439011',
  sourceType: 'html',
  sourceUrl: null,
  label: 'Landing Page HTML',
  originalCode: '<html>\n<body>\n<img src="hero.png" />\n</body>\n</html>',
  renderedHtml: '<html><body><img src="hero.png" /></body></html>',
  fixedCode: '<html lang="en">\n<body>\n<img src="hero.png" alt="Hero" />\n</body>\n</html>',
  score: 68,
  summary: { critical: 1, serious: 1, moderate: 0, minor: 0, total: 2 },
  issues: [
    {
      ruleId: 'image-alt',
      impact: 'critical',
      wcagCriteria: ['WCAG 2.0 A · SC 1.1.1'],
      help: 'Images must have alternate text',
      helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/image-alt',
      selector: 'img',
      htmlSnippet: '<img src="hero.png">',
      explanation: 'Screen readers announce images using their alt text.',
      suggestedFix: 'Add a concise alt attribute.',
    },
    {
      ruleId: 'html-has-lang',
      impact: 'serious',
      wcagCriteria: ['WCAG 2.0 A · SC 3.1.1'],
      help: '<html> element must have a lang attribute',
      helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/html-has-lang',
      selector: 'html',
      htmlSnippet: '<html>',
      explanation: 'Screen readers need lang to choose pronunciation.',
      suggestedFix: 'Add lang="en" to <html>.',
    },
  ],
  aiProvider: 'rule-based',
  aiFallbackUsed: false,
  createdAt: '2026-12-10T10:00:00.000Z',
};

function renderApp(initialEntries: string[] = ['/']) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter
        initialEntries={initialEntries}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('A11y Pilot Web App', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders WCAG landmarks, skip link, and primary navigation', () => {
    renderApp(['/']);

    expect(screen.getByRole('link', { name: /skip to main content/i })).toHaveAttribute(
      'href',
      '#main-content',
    );
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: /primary/i })).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
  });

  it('supports WAI-ARIA keyboard navigation across URL / HTML / React tabs', async () => {
    const user = userEvent.setup();
    renderApp(['/']);

    const htmlTab = screen.getByRole('tab', { name: /html snippet/i });
    const jsxTab = screen.getByRole('tab', { name: /react \(jsx\)/i });
    const urlTab = screen.getByRole('tab', { name: /public url/i });

    expect(htmlTab).toHaveAttribute('aria-selected', 'true');

    htmlTab.focus();
    await user.keyboard('{ArrowRight}');
    expect(jsxTab).toHaveAttribute('aria-selected', 'true');
    expect(jsxTab).toHaveFocus();

    await user.keyboard('{End}');
    expect(urlTab).toHaveAttribute('aria-selected', 'true');
    expect(urlTab).toHaveFocus();

    await user.keyboard('{Home}');
    expect(htmlTab).toHaveAttribute('aria-selected', 'true');
  });

  it('shows accessible validation errors on empty submit or invalid URL', async () => {
    const user = userEvent.setup();
    renderApp(['/']);

    await user.click(screen.getByRole('button', { name: /run accessibility audit/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/input is required/i);

    await user.click(screen.getByRole('tab', { name: /public url/i }));
    await user.type(screen.getByLabelText(/public http/i), 'ftp://bad.example');
    await user.click(screen.getByRole('button', { name: /run accessibility audit/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/http:\/\/ or https:\/\//i);
  });

  it('submits an HTML audit, announces completion via live region, and displays grouped issues + diff', async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(SAMPLE_AUDIT), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      }),
    );

    renderApp(['/']);

    await user.click(screen.getByRole('button', { name: /load sample html snippet/i }));
    await user.click(screen.getByRole('button', { name: /run accessibility audit/i }));

    await waitFor(() => {
      expect(screen.getByText('68/100')).toBeInTheDocument();
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/audits',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(screen.getByText(/images must have alternate text/i)).toBeInTheDocument();
    expect(screen.getByText(/critical impact issues/i)).toBeInTheDocument();
    expect(screen.getByText(/serious impact issues/i)).toBeInTheDocument();
    expect(screen.getByText(/screen readers announce images/i)).toBeInTheDocument();

    // Switch diff viewer modes
    await user.click(screen.getByRole('button', { name: /^unified$/i }));
    expect(screen.getByRole('table', { name: /unified code diff/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /fixed only/i }));
    expect(screen.getByText(/<html lang="en">/)).toBeInTheDocument();
  });

  it('renders History page with source filter, URL trend chart, and delete action', async () => {
    const user = userEvent.setup();

    const listResponse: PaginatedAuditsResponse = {
      items: [
        {
          id: SAMPLE_AUDIT.id,
          sourceType: 'url',
          sourceUrl: 'https://example.com/',
          label: 'Example Homepage',
          score: 84,
          summary: { critical: 0, serious: 1, moderate: 0, minor: 2, total: 3 },
          aiProvider: 'rule-based',
          createdAt: SAMPLE_AUDIT.createdAt,
        },
      ],
      pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
    };

    const trendResponse: ScoreTrendResponse = {
      url: 'https://example.com/',
      points: [
        { id: '1', score: 62, totalIssues: 5, createdAt: '2026-12-01T10:00:00.000Z' },
        { id: '2', score: 84, totalIssues: 3, createdAt: '2026-12-10T10:00:00.000Z' },
      ],
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (init?.method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      if (url.startsWith('/api/audits/urls')) {
        return new Response(JSON.stringify({ urls: ['https://example.com/'] }), { status: 200 });
      }
      if (url.startsWith('/api/audits/trends')) {
        return new Response(JSON.stringify(trendResponse), { status: 200 });
      }
      return new Response(JSON.stringify(listResponse), { status: 200 });
    });

    renderApp(['/history']);

    await waitFor(() => {
      expect(screen.getByText('Example Homepage')).toBeInTheDocument();
    });

    expect(
      await screen.findByRole('img', { name: /accessibility score trend/i }),
    ).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/filter by source/i), 'html');
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('sourceType=html'),
        expect.anything(),
      );
    });

    await user.click(screen.getByRole('button', { name: /delete audit example homepage/i }));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        `/api/audits/${SAMPLE_AUDIT.id}`,
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
  });

  it('renders AuditDetailPage for a saved audit ID', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(SAMPLE_AUDIT), { status: 200 }),
    );

    renderApp([`/audits/${SAMPLE_AUDIT.id}`]);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /audit report: landing page html/i }),
      ).toBeInTheDocument();
    });
    expect(screen.getByText('68/100')).toBeInTheDocument();
  });

  it('renders accessible SVG ScoreTrendChart and toggles its companion data table', async () => {
    const user = userEvent.setup();
    render(
      <ScoreTrendChart
        url="https://example.com"
        points={[
          { id: 'a', score: 55, totalIssues: 4, createdAt: '2026-12-01T12:00:00.000Z' },
          { id: 'b', score: 92, totalIssues: 1, createdAt: '2026-12-05T12:00:00.000Z' },
        ]}
      />,
    );

    expect(
      screen.getByRole('img', { name: /first score: 55, latest score: 92/i }),
    ).toBeInTheDocument();

    const toggleBtn = screen.getByRole('button', { name: /show data table/i });
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');

    await user.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('55/100')).toBeInTheDocument();
    expect(screen.getByText('92/100')).toBeInTheDocument();
  });
});
