# syntax=docker/dockerfile:1
# PAWA Shop — Next.js 16 (standalone output). Build context = ./shop.

FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@10.22.0 --activate
# pnpm 10 menolak postinstall build (sharp, dst.) di mode non-interaktif tanpa flag ini.
ENV PNPM_CONFIG_DANGEROUSLY_ALLOW_ALL_BUILDS=true
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app

FROM base AS builder
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
# NEXT_PUBLIC_* di-inline saat build, jadi harus berupa build arg.
ARG NEXT_PUBLIC_BACKEND_URL
ENV NEXT_PUBLIC_BACKEND_URL=$NEXT_PUBLIC_BACKEND_URL
ENV NEXT_OUTPUT=standalone
RUN test -n "$NEXT_PUBLIC_BACKEND_URL" && pnpm build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=builder --chown=node:node /app/.next/standalone ./
# Static & public tidak ikut standalone.
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/ >/dev/null 2>&1 || exit 1
CMD ["node", "server.js"]
