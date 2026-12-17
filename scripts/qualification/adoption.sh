#!/bin/sh
set -eu

root=$(cd "$(dirname "$0")/../.." && pwd)
target=$(cd "$1" && pwd)
extension=$2
case "$extension" in mjs|ts) ;; *) printf 'Expected mjs or ts config\n' >&2; exit 2 ;; esac

package_metadata=$root/scripts/qualification/fixture-package.json
version=$(node -p 'require(process.argv[1]).version' "$package_metadata")
node_image='node:26.15.0-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f'
valkey_image='valkey/valkey:9.2.2-alpine@sha256:ae04a5023e8dcdcf6aee74542ca38e1e55769bad888e7b2fb99c232b6a63b21a'
context=$(mktemp -d)
project=next-infra-adoption-$extension-$$
build_image=$project:install
release_image=$project:$version
cleanup() {
  docker rm -f "$project-a" "$project-b" "$project-origin" "$project-valkey" >/dev/null 2>&1 || :
  docker network rm "$project" >/dev/null 2>&1 || :
  docker image rm "$build_image" >/dev/null 2>&1 || :
  if [ -n "${NEXT_CANARY_VERSION:-}" ] || [ ! -f "$target/image-$extension.ref" ]; then
    docker image rm "$release_image" >/dev/null 2>&1 || :
  fi
  rm -rf "$context"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Only fixture files and the packed runtime enter the independent build context.
cp -R "$root/examples/independent-app/." "$context/"
cp "$target/runtime.tgz" "$context/runtime.tgz"
docker buildx build --load --target install --build-arg "NEXT_CANARY_VERSION=${NEXT_CANARY_VERSION:-}" --tag "$build_image" "$context"
if [ -n "${NEXT_CANARY_VERSION:-}" ]; then
  docker run --rm "$build_image" cat package-lock.json > "$target/canary-package-lock.json"
  docker run --rm "$build_image" node -e '
    const expected = process.argv[1]
    const version = require("next/package.json").version
    if (version !== expected) throw new Error("resolved Next.js version mismatch")
    console.log(JSON.stringify({ next: version, node: process.version }))
  ' "$NEXT_CANARY_VERSION" > "$target/canary-runtime.json"
fi
docker run --rm "$build_image" npm ls next next-infra-qualification-fixture
if [ "$extension" = mjs ] && [ -z "${NEXT_CANARY_VERSION:-}" ]; then
  docker run --rm "$build_image" npm sbom --omit=dev --sbom-format=spdx > "$target/npm-sbom.spdx.json"
  docker run --rm "$build_image" node -e '
    const lock = require("./package-lock.json")
    const licenses = Object.entries(lock.packages).filter(([, value]) => !value.dev)
    console.log(JSON.stringify(licenses.map(([name, value]) => ({
      name, version: value.version, license: value.license ?? "UNKNOWN"
    })), null, 2))
  ' > "$target/npm-licenses.json"
fi

revision=$(git -C "$root" rev-parse HEAD)
BUILDX_METADATA_PROVENANCE=max docker buildx build --load \
  --build-arg "NEXT_CANARY_VERSION=${NEXT_CANARY_VERSION:-}" --build-arg "CONFIG_EXT=$extension" \
  --label "org.opencontainers.image.version=$version" \
  --label "org.opencontainers.image.revision=$revision" \
  --metadata-file "$target/build-$extension.json" \
  --tag "$release_image" "$context"

docker network create --internal "$project" >/dev/null
docker run -d --name "$project-valkey" --network "$project" --network-alias valkey "$valkey_image" >/dev/null
docker run -d --name "$project-origin" --network "$project" --network-alias origin \
  --mount "type=bind,src=$context/origin.mjs,dst=/origin.mjs,readonly" "$node_image" node /origin.mjs >/dev/null
for replica in a b; do
  docker run -d --name "$project-$replica" --network "$project" --network-alias "$replica" \
    --env REDIS_URL=redis://valkey:6379 "$release_image" >/dev/null
done
if ! docker run --rm --network "$project" \
  --mount "type=bind,src=$context/adoption.test.mjs,dst=/adoption.test.mjs,readonly" \
  "$node_image" node --test /adoption.test.mjs; then
  docker logs "$project-a" >&2
  docker logs "$project-b" >&2
  exit 1
fi

if [ -z "${NEXT_CANARY_VERSION:-}" ]; then
  printf '%s\n' "$release_image" > "$target/image-$extension.ref"
  docker run --rm --network none "$release_image" sh -ec \
    'find .next/static -type f -print0 | sort -z | xargs -0 sha256sum' > "$target/assets-$extension.sha256"
  audit_status=0
  docker run --rm "$build_image" npm audit --omit=dev --audit-level=high --json > "$target/npm-audit-$extension.json" || audit_status=$?
  printf '%s\n' "$audit_status" > "$target/npm-audit-$extension.exit"
fi
