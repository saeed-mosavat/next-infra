FROM node:26.15.0-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f AS dependencies
WORKDIR /workspace
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY examples/framework-probes/package.json examples/framework-probes/
RUN npm install -g pnpm@12.4.2 && pnpm install --frozen-lockfile

FROM dependencies AS build
ARG RELEASE
ARG ROUTER_FIXTURE=hybrid
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /workspace/examples/framework-probes
COPY examples/local-routing/fixture/ ./
RUN node assemble.mjs "$RELEASE" "$ROUTER_FIXTURE" prepare \
    && pnpm exec next build --webpack \
    && node assemble.mjs "$RELEASE" "$ROUTER_FIXTURE" package

FROM node:26.15.0-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f
WORKDIR /app
COPY --from=build --chown=node:node /workspace/examples/framework-probes/.next/standalone/ ./
WORKDIR /app/examples/framework-probes
USER node
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 NEXT_TELEMETRY_DISABLED=1
CMD ["node", "server.js"]
