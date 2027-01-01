FROM node:24-bookworm-slim AS build
WORKDIR /srv
COPY package.json package-lock.json ./
COPY tools/utf8-limit/ tools/utf8-limit/
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY server/ server/
RUN ./node_modules/.bin/esbuild server/index.ts --bundle --platform=node --format=cjs --outfile=dist/server/portable/gateway.js

FROM node:24-bookworm-slim
WORKDIR /srv
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates php-cli php-curl php-mbstring php-mysql php-pgsql && rm -rf /var/lib/apt/lists/*
COPY --chown=node:node hosting/private/*.php hosting/private/
COPY --from=build /srv/dist/ dist/
USER node
CMD ["node","dist/server/portable/gateway.js"]
