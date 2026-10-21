FROM node:24-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && install -d /usr/share/postgresql-common/pgdg \
    && curl --fail --silent --show-error \
      https://www.postgresql.org/media/keys/ACCC4CF8.asc \
      -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
    && echo 'deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main' \
      > /etc/apt/sources.list.d/pgdg.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends postgresql-client-17 postgresql-17 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY server/package.json server/package-lock.json ./
RUN npm ci --include=dev

COPY server/ ./
COPY shared/ /shared/
COPY client/src/offline/grant.js /client/src/offline/grant.js
RUN DATABASE_URL=postgresql://build:build@127.0.0.1:5432/eopd npm run prisma:generate \
    && mkdir -p storage/backups storage/exports \
    && chown -R node:node storage

ENV NODE_ENV=production
USER node
CMD ["sh", "-c", "node scripts/assert-production.js && npm start"]
