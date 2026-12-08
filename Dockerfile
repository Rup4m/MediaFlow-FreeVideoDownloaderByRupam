# MediaFlow API / worker image (monorepo build).
#   docker build -t mediaflow-api .                              → API
#   docker build -t mediaflow-worker --build-arg APP=worker .    → worker
ARG APP=api

FROM node:22-bookworm-slim AS build
ARG APP
WORKDIR /repo
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl && rm -rf /var/lib/apt/lists/* && corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages ./packages
COPY apps/${APP} ./apps/${APP}
# Installs only this app and its workspace dependencies (ffmpeg-static downloads a Linux binary here;
# prisma generate runs during the database package build and targets this same Debian base).
RUN pnpm install --frozen-lockfile --filter "@mediaflow/${APP}..." \
 && pnpm --filter "@mediaflow/${APP}..." build

FROM node:22-bookworm-slim
ARG APP
ENV NODE_ENV=production TEMP_DIR=/tmp/mediaflow PORT=4000
WORKDIR /repo
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl && rm -rf /var/lib/apt/lists/* \
 && useradd --create-home --uid 10001 mediaflow && mkdir -p /tmp/mediaflow && chown mediaflow /tmp/mediaflow
COPY --from=build --chown=mediaflow /repo /repo
USER mediaflow
WORKDIR /repo/apps/${APP}
EXPOSE 4000
CMD ["node", "dist/main.js"]
