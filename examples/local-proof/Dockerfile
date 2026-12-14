FROM node:26.15.0-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f AS workspace

ENV CI=1 NEXT_TELEMETRY_DISABLED=1
RUN npm install --global --ignore-scripts pnpm@12.4.2
WORKDIR /workspace
RUN chown node:node /workspace

COPY --chown=node:node package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY --chown=node:node examples/framework-probes/package.json examples/framework-probes/
USER node
RUN pnpm --filter @next-infra/framework-probes install --frozen-lockfile

COPY --chown=node:node examples/framework-probes/ examples/framework-probes/
COPY --chown=node:node examples/local-proof/ examples/local-proof/

FROM workspace AS build
ARG PROBE_CANDIDATE=native
ARG PROBE_IMAGES=0
ARG PROBE_IMAGE_VARIANTS=1
ARG PROBE_RELEASE=release-a
ENV PROBE_CANDIDATE=$PROBE_CANDIDATE PROBE_IMAGES=$PROBE_IMAGES \
    PROBE_IMAGE_VARIANTS=$PROBE_IMAGE_VARIANTS PROBE_RELEASE=$PROBE_RELEASE \
    PROBE_LOCAL_PROOF=1
RUN node examples/local-proof/build.mjs
RUN mkdir -p examples/framework-probes/public

FROM node:26.15.0-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f AS production
ARG PROBE_CANDIDATE=native
ARG PROBE_IMAGES=0
ARG PROBE_IMAGE_VARIANTS=1
ARG PROBE_RELEASE=release-a
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000 \
    PROBE_CANDIDATE=$PROBE_CANDIDATE PROBE_IMAGES=$PROBE_IMAGES \
    PROBE_IMAGE_VARIANTS=$PROBE_IMAGE_VARIANTS PROBE_RELEASE=$PROBE_RELEASE
COPY --from=build --chown=node:node /workspace/examples/framework-probes/.next/standalone/ /app/
WORKDIR /app/examples/framework-probes
COPY --from=build --chown=node:node /workspace/examples/framework-probes/.next/static/ .next/static/
COPY --from=build --chown=node:node /workspace/examples/framework-probes/public/ public/
USER node
EXPOSE 3000
CMD ["node", "server.js"]
