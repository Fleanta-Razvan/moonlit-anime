# Stage 1: Build React + TypeScript + Tailwind frontend
FROM node:24-alpine AS client-builder
WORKDIR /app/client

COPY client/package*.json ./
RUN npm ci

COPY client/ ./
RUN npm run build

# Stage 2: Minimal production runtime (uses Node 24 built-in node:sqlite — zero native C++ deps)
FROM node:24-alpine AS runtime
WORKDIR /app/server

ARG BUILD_TIME=unknown
ENV NODE_ENV=production
ENV PORT=3002
ENV HOST=0.0.0.0
ENV DATA_DIR=/app/data
ENV BUILD_TIME=${BUILD_TIME}

COPY server/package*.json ./
RUN npm install --omit=dev

COPY server/src ./src
COPY --from=client-builder /app/client/dist /app/client/dist

RUN mkdir -p /app/data && chown -R node:node /app
USER node

EXPOSE 3002

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/api/health || exit 1

CMD ["node", "src/index.js"]
