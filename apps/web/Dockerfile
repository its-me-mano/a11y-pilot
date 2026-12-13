# Stage 1: Build shared package and Vite production bundle
FROM node:20-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY apps/web/package.json apps/web/tsconfig.json apps/web/vite.config.ts apps/web/index.html ./apps/web/
COPY apps/api/package.json ./apps/api/

RUN npm ci --workspace=@a11y-pilot/shared --workspace=@a11y-pilot/web --include-workspace-root

COPY packages/shared/src ./packages/shared/src
COPY apps/web/src ./apps/web/src

RUN npm run build --workspace=@a11y-pilot/shared && npm run build --workspace=@a11y-pilot/web

# Stage 2: Serve static bundle with nginx and reverse-proxy /api to API container
FROM nginx:1.27-alpine AS runner

COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
