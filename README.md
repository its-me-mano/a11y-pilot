# A11y Pilot

An AI accessibility copilot for frontend developers. Paste a public URL, an HTML snippet, or a React (JSX) component to audit it against WCAG 2.x rules with `axe-core`, read plain-English explanations for every violation, inspect a side-by-side diff of proposed fixes, and track scores over time.

![A11y Pilot screenshot placeholder](docs/screenshot-placeholder.png)

> **Note:** Replace `docs/screenshot-placeholder.png` with a screenshot of the Audit Results & Diff view after running locally.

## Architecture

```mermaid
flowchart LR
  User["Developer Browser\n(React 18 + Vite + TanStack Query)"] -->|REST JSON| API["Express API\n(Node.js + TypeScript + Zod)"]

  subgraph AuditPipeline["Audit Pipeline"]
    Fetcher["Safe URL Fetcher\n(SSRF + Timeout + Size Cap)"]
    JsxSandbox["JSX Renderer\n(@babel/standalone + vm + react-dom/server)"]
    Axe["Audit Engine\n(axe-core in isolated jsdom + contrast analyzer)"]
    AiLayer["AiProvider\n(RuleBasedProvider | OpenAI | Gemini + Zod fallback)"]
  end

  API --> Fetcher
  API --> JsxSandbox
  Fetcher --> Axe
  JsxSandbox --> Axe
  Axe --> AiLayer
  API <--> Mongo[("MongoDB\n(Mongoose)")]
  Lambda["AWS Lambda + API Gateway\n(serverless-http + SAM)"] -. wraps .-> API
```

## Monorepo Layout

- `packages/shared` (`@a11y-pilot/shared`): Shared Zod schemas, TypeScript types, WCAG tag formatter, score calculator, and LCS line diff utility.
- `apps/api` (`@a11y-pilot/api`): Express REST API, Mongoose models, SSRF-protected URL fetcher, sandboxed JSX renderer, `axe-core` audit engine, pluggable AI providers, OpenAPI 3 spec (`apps/api/openapi.yaml`), and AWS Lambda wrapper (`apps/api/src/lambda.ts`).
- `apps/web` (`@a11y-pilot/web`): WCAG 2.1 AA compliant React 18 SPA with React Router, TanStack Query, plain CSS Modules, accessible WAI-ARIA tabs, side-by-side code diff viewer, and a zero-dependency SVG score trend chart.
- `infra/template.yaml`: AWS SAM template for deploying the API to API Gateway + Lambda with secrets loaded from SSM Parameter Store.

## Local Setup

### Prerequisites

- Node.js 20+ and npm
- MongoDB running locally on `mongodb://127.0.0.1:27017` (or via Docker: `docker run -d -p 27017:27017 mongo:7`)

### Install & Run

```bash
# 1. Install all workspace dependencies
npm i

# 2. Copy example environment variables (optional; defaults work out of the box)
cp .env.example .env

# 3. Start both API (port 4000) and Web (port 5173)
npm run dev
```

Open `http://localhost:5173` in your browser. Vite proxies `/api/*` requests to `http://127.0.0.1:4000`.

## Environment Variables

See [`.env.example`](.env.example) for the complete list:

| Variable               | Default                                | Description                                                          |
| ---------------------- | -------------------------------------- | -------------------------------------------------------------------- |
| `PORT`                 | `4000`                                 | Express server port                                                  |
| `MONGODB_URI`          | `mongodb://127.0.0.1:27017/a11y-pilot` | MongoDB connection string                                            |
| `CORS_ORIGIN`          | `http://localhost:5173`                | Allowed frontend origin(s), comma-separated                          |
| `OPENAI_API_KEY`       | _(empty)_                              | Optional OpenAI API key; if unset, falls back to `RuleBasedProvider` |
| `OPENAI_MODEL`         | `gpt-4o-mini`                          | OpenAI model used when `OPENAI_API_KEY` is set                       |
| `GEMINI_API_KEY`       | _(empty)_                              | Optional Gemini API key (used if `OPENAI_API_KEY` is unset)          |
| `GEMINI_MODEL`         | `gemini-2.0-flash`                     | Gemini model used when `GEMINI_API_KEY` is set                       |
| `RATE_LIMIT_WINDOW_MS` | `60000`                                | Rate-limit window in milliseconds for `POST /api/audits`             |
| `RATE_LIMIT_MAX`       | `30`                                   | Max audit creations per IP per window                                |
| `FETCH_TIMEOUT_MS`     | `8000`                                 | Remote URL fetch timeout in milliseconds                             |
| `MAX_FETCH_BYTES`      | `1048576`                              | Maximum fetched HTML response size (1 MiB)                           |
| `MAX_BODY_SIZE`        | `256kb`                                | Maximum JSON request payload size                                    |
| `VITE_API_BASE_URL`    | _(empty)_                              | Optional API base URL override for the web bundle                    |

## Scripts & Testing

```bash
npm run lint       # ESLint + Prettier check across all workspaces
npm run typecheck  # TypeScript strict typecheck across shared, api, web
npm test           # Run all Vitest suites (shared + API Supertest/mongodb-memory-server + Web RTL)
npm run build      # Build shared, api, and web production bundles
```

## Docker

Run the full stack (MongoDB + API + Nginx-hosted Web SPA) using Docker Compose:

```bash
docker compose up --build
```

- Web UI: `http://localhost:8080`
- API directly: `http://localhost:4000/api/health`

## AWS SAM Deployment

`apps/api/src/lambda.ts` wraps the Express app with `serverless-http` and reuses Mongoose connections across warm Lambda invocations. `infra/template.yaml` provisions an HTTP API Gateway + Lambda function reading `MONGODB_URI` and optional AI keys from AWS SSM Parameter Store.

```bash
# 1. Build shared and api artifacts
npm run build --workspace=@a11y-pilot/shared
npm run build --workspace=@a11y-pilot/api

# 2. Store secrets in AWS SSM Parameter Store (once per environment)
aws ssm put-parameter --name /a11y-pilot/prod/mongodb-uri --type SecureString --value "mongodb+srv://..."
aws ssm put-parameter --name /a11y-pilot/prod/openai-api-key --type SecureString --value ""

# 3. Validate, build, and deploy with AWS SAM CLI
sam validate -t infra/template.yaml
sam build -t infra/template.yaml
sam deploy --guided -t infra/template.yaml
```

## Key Design Decisions

1. **Deterministic default AI layer with strict schema fallback**: `RuleBasedProvider` works with zero external API keys so local development, CI, and demos are fast and reproducible. When `OPENAI_API_KEY` or `GEMINI_API_KEY` is provided, LLM responses are validated against a shared Zod schema and silently fall back to `RuleBasedProvider` on any error without ever logging keys.
2. **Isolated JSX sandboxing & SSRF defenses**: Pasted JSX is transpiled via `@babel/standalone` and executed in a Node `vm` context with a 500ms timeout, no Node globals, and `codeGeneration: { strings: false, wasm: false }`. URL audits enforce `http`/`https`, reject private/loopback/link-local/metadata IP ranges (including DNS resolution and redirect targets), and cap both timeout and response bytes.
3. **Isolated `axe-core` execution in `jsdom` + inline contrast analysis**: `axe.source` is injected into a per-request `JSDOM` (`runScripts: 'outside-only'`) so untrusted `<script>` tags never run and concurrent requests never share DOM globals. Because `jsdom` lacks a layout/canvas paint engine for `color-contrast`, a deterministic WCAG 2.1 AA contrast analyzer supplements `axe-core` for inline styles.
4. **Eating our own dogfood (WCAG AA UI)**: The frontend implements a skip link, semantic landmarks, WAI-ARIA keyboard-navigable tabs, verified >= 4.5:1 contrast tokens, ARIA live announcements for async audit/delete states, `+`/`-` diff markers so diffs never rely on color alone, and an accessible SVG chart with a companion data table.

## What I'd Do Next

- Add an optional Playwright/Chromium runner mode behind a feature flag for full computed-style contrast, SPA client-side rendering, and focus-ring checks on live URLs.
- Support GitHub Action / CLI integration (`npx a11y-pilot check`) to fail PR builds when accessibility scores regress below a threshold.
- Add user authentication and team workspaces so organizations can schedule recurring URL audits and receive webhook alerts on score drops.
- AST-based JSX codemods (via Babel AST transforms) to handle multi-line expressions and custom design-system component props even more accurately.
