# 線上展示版：網站與 MySQL 放在同一個容器，可以在免費主機上執行。
# 資料存在容器內，重新啟動就會還原，所以只適合展示，不能存放真實資料。
FROM node:22-bookworm-slim AS node

FROM ubuntu:24.04 AS base
RUN apt-get update \
  && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ca-certificates openssl mysql-server-core-8.0 mysql-client-8.0 \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --system --home /nonexistent --shell /usr/sbin/nologin mysql
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
  && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx

FROM base AS build
WORKDIR /app
COPY backend/package*.json backend/
COPY frontend/package*.json frontend/
RUN npm ci --prefix backend && npm ci --prefix frontend
COPY . .
RUN npm run build --prefix frontend && npm run build --prefix backend

FROM base
COPY deploy/my.cnf /etc/mysql/my.cnf
COPY --chown=mysql:mysql --from=build /app/backend /app/backend
COPY --chown=mysql:mysql --from=build /app/frontend/dist /app/frontend/dist
COPY deploy/*.sh /app/deploy/
RUN install -d -o mysql -g mysql /var/run/mysqld /var/lib/mysql
WORKDIR /app/backend
USER mysql
ENV HOME=/tmp NODE_ENV=production DEMO_MODE=1 TRUST_PROXY=1 PORT=10000 \
  DATABASE_URL="mysql://carelink:local-only@127.0.0.1:3306/carelink?connection_limit=5"
RUN bash /app/deploy/prepare.sh
EXPOSE 10000
CMD ["bash", "/app/deploy/start.sh"]
