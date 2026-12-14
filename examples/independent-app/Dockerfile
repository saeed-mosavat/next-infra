FROM node:26.15.0-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f AS install
ENV CI=1 NEXT_TELEMETRY_DISABLED=1
WORKDIR /fixture
COPY package.json package-lock.json runtime.tgz refresh-integrity.mjs ./
ARG NEXT_CANARY_VERSION
RUN node refresh-integrity.mjs && \
    if [ -n "$NEXT_CANARY_VERSION" ]; then \
      npm install --ignore-scripts --no-audit --no-fund --save-exact "next@$NEXT_CANARY_VERSION"; \
    else \
      npm ci --ignore-scripts --no-audit --no-fund; \
    fi
RUN test ! -L node_modules/next-infra-qualification-fixture && \
    test -f node_modules/next-infra-qualification-fixture/LICENSE && \
    test -f node_modules/next-infra-qualification-fixture/NOTICE && \
    node -e 'require("next-infra-qualification-fixture")'

FROM install AS build
COPY tsconfig.json config.template ./
COPY app ./app
ARG CONFIG_EXT
RUN case "$CONFIG_EXT" in mjs|ts) cp config.template "next.config.$CONFIG_EXT" ;; *) exit 2 ;; esac
RUN npm run typecheck && npm run build
RUN test -f .next/standalone/node_modules/next-infra-qualification-fixture/local-proof/handler.cjs

FROM node:26.15.0-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f AS production
WORKDIR /app
ENV HOSTNAME=0.0.0.0 PORT=3000 NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /fixture/.next/standalone/ ./
COPY --from=build --chown=node:node /fixture/.next/static/ .next/static/
USER node
CMD ["node", "server.js"]
