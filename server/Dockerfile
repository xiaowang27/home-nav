# ---------- 1. 前端构建 ----------
FROM node:22-bookworm-slim AS web-build
WORKDIR /build/web
COPY web/package*.json ./
RUN if [ -f package-lock.json ]; then \
      npm ci --no-audit --no-fund; \
    else \
      npm install --no-audit --no-fund; \
    fi
COPY web/ ./
ARG VITE_BASE_PATH=/nav/
ENV VITE_BASE_PATH=${VITE_BASE_PATH}
RUN npm run build

# ---------- 2. 后端依赖 ----------
FROM node:22-bookworm-slim AS server-deps
WORKDIR /build/server
COPY server/package*.json ./
RUN if [ -f package-lock.json ]; then \
      npm ci --omit=dev --no-audit --no-fund; \
    else \
      npm install --omit=dev --no-audit --no-fund; \
    fi || ( \
      apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
      && npm rebuild better-sqlite3 --build-from-source )

# ---------- 3. 运行时 ----------
FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY --from=server-deps /build/server/node_modules ./node_modules
COPY server/package.json ./package.json
COPY server/src ./src
COPY --from=web-build /build/web/dist ./public
COPY server/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

RUN set -eux; \
    # entrypoint 靠 setpriv 降权，基础镜像若不带 util-linux 就要补上，
    # 否则容器会因为 "setpriv: not found" 直接起不来
    if ! command -v setpriv >/dev/null 2>&1; then \
      apt-get update; \
      apt-get install -y --no-install-recommends util-linux; \
      rm -rf /var/lib/apt/lists/*; \
    fi; \
    mkdir -p /app/data; \
    chown -R node:node /app; \
    chmod +x /usr/local/bin/docker-entrypoint.sh

# entrypoint 需要 root 来修正挂载卷的属主，进去后由它降权到 node
USER root

ENV PORT=8787 \
    DATA_DIR=/app/data \
    STATIC_DIR=/app/public \
    BASE_PATH=/nav

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "src/index.js"]
