FROM node:22-alpine AS base

RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /app

COPY package.json pnpm-workspace.yaml ./
COPY packages/shared-types/package.json ./packages/shared-types/
COPY apps/api/package.json ./apps/api/

RUN pnpm install --filter @devcrew/api... --prod --frozen-lockfile=false

COPY packages/shared-types ./packages/shared-types
COPY apps/api ./apps/api

RUN addgroup -S devcrew && adduser -S devcrew -G devcrew && chown -R devcrew:devcrew /app
USER devcrew

EXPOSE 5000
CMD ["node", "apps/api/src/server.js"]
