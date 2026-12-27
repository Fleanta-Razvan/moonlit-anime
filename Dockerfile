# Stage 1: Build React + TypeScript + Tailwind frontend
FROM node:24-slim AS client-builder
WORKDIR /app/client

COPY client/package*.json ./
RUN npm ci

COPY client/ ./
RUN npm run build

# Stage 2: Production runtime (node:24-slim provides glibc for native ONNX Runtime CPU embeddings + built-in node:sqlite)
FROM node:24-slim AS runtime
WORKDIR /app/server

ARG BUILD_TIME=unknown
ENV NODE_ENV=production
ENV PORT=3001
ENV HOST=0.0.0.0
ENV DATA_DIR=/app/data
ENV HF_HOME=/app/data/models
ENV TRANSFORMERS_CACHE=/app/data/models
ENV BUILD_TIME=${BUILD_TIME}

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl gosu \
  && rm -rf /var/lib/apt/lists/*

COPY server/package*.json ./
RUN npm ci --omit=dev || npm install --omit=dev

COPY server/src ./src
COPY --from=client-builder /app/client/dist /app/client/dist
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

# Normalize LF line endings (safe when built from Windows) and set ownership for non-root runtime
RUN sed -i 's/\r$//' /usr/local/bin/docker-entrypoint.sh \
  && chmod +x /usr/local/bin/docker-entrypoint.sh \
  && mkdir -p /app/data/avatars /app/data/models /app/data/backups \
  && chown -R node:node /app

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS http://127.0.0.1:${PORT}/api/health >/dev/null || exit 1

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "src/index.js"]
