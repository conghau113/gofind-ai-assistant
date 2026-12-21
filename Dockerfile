# syntax=docker/dockerfile:1
FROM node:24-slim AS deps
# Công cụ biên dịch phòng khi better-sqlite3 không có bản dựng sẵn.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --no-audit --no-fund
COPY . .

# Chạy test bằng Docker: docker build --target test . (compose không build stage này)
FROM deps AS test
RUN npm run typecheck && npm test

FROM deps AS build
RUN npm run build \
  && npm prune --omit=dev --no-audit --no-fund \
  && node -e "new (require('better-sqlite3'))(':memory:').close()"

FROM node:24-slim
ENV NODE_ENV=production PORT=3000 DATA_DIR=/app/data
WORKDIR /app
COPY --from=build /app /app
RUN mkdir -p /app/data && chown node:node /app/data
USER node
WORKDIR /app/server
EXPOSE 3000
CMD ["node", "src/index.ts"]
