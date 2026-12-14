#!/bin/sh
set -eu

root=$(cd "$(dirname "$0")/../.." && pwd)
target=$(cd "$1" && pwd)
test -z "$(ls -A "$target")" || { printf 'Evidence directory must be empty\n' >&2; exit 2; }

mode=${QUALIFICATION_MODE:-promotion}
case "$mode" in regression|promotion) ;; *) printf 'Expected regression or promotion mode\n' >&2; exit 2 ;; esac

registry=next-infra-candidate-registry-$$
registry_image='registry:3.0.0@sha256:6c5666b861f3505b116bb9aa9b25175e71210414bd010d92035ff64018f9457e'
transfer='quay.io/skopeo/stable:v1.21.0@sha256:a585e4a3b8a045baa87c7f1b2f940d6d299ebede85ab3f2419d52d2264eefc93'
node_image='node:26.15.0-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f'
scanner='aquasec/trivy:0.68.2@sha256:05d0126976bdedcd0782a0336f77832dbea1c81b9cc5e4b3a5ea5d2ec863aca7'
candidate_version=$(node -p 'require(process.argv[1]).version' "$root/scripts/qualification/fixture-package.json")
staging=$(mktemp -d)
imported=$registry:imported
cleanup() {
  docker rm -fv "$registry" >/dev/null 2>&1 || :
  docker network rm "$registry" >/dev/null 2>&1 || :
  docker image rm "$imported" >/dev/null 2>&1 || :
  for ref in "$target"/image-*.ref; do
    if [ -f "$ref" ]; then docker image rm "$(cat "$ref")" >/dev/null 2>&1 || :; fi
  done
  rm -rf "$staging"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

sh "$root/scripts/qualification/pack.sh" "$target"
if [ "${CANARY:-0}" = 1 ]; then
  docker run --rm "$node_image" npm view next@canary version > "$target/canary-next-version.txt"
  NEXT_CANARY_VERSION=$(cat "$target/canary-next-version.txt")
  test -n "$NEXT_CANARY_VERSION"
  export NEXT_CANARY_VERSION
  sh "$root/scripts/qualification/adoption.sh" "$target" mjs
  exit
fi
sh "$root/scripts/qualification/adoption.sh" "$target" mjs
sh "$root/scripts/qualification/adoption.sh" "$target" ts

docker network create --internal "$registry" >/dev/null
docker run -d --name "$registry" --network "$registry" --network-alias fixture-registry "$registry_image" >/dev/null
docker save -o "$staging/source.tar" "$(cat "$target/image-mjs.ref")"
skopeo() {
  docker run --rm --user "$(id -u):$(id -g)" --network "$registry" \
    --mount "type=bind,src=$staging,dst=/scan" "$transfer" "$@"
}
verified_registry=fixture-registry:5000
repository=$verified_registry/qualification
skopeo copy --retry-times 3 --dest-tls-verify=false --digestfile=/scan/pushed.digest \
  docker-archive:/scan/source.tar "docker://$repository:$candidate_version" > "$target/registry-push.txt"
digest=$(cat "$staging/pushed.digest")
docker run --rm --network "$registry" --user "$(id -u):$(id -g)" \
  --mount "type=bind,src=$root/scripts/qualification/registry.mjs,dst=/registry.mjs,readonly" \
  --mount "type=bind,src=$target,dst=/evidence" "$node_image" \
  node /registry.mjs "$verified_registry" "$digest" "$candidate_version" /evidence
skopeo copy --src-tls-verify=false "docker://$repository@$digest" "docker-archive:/scan/image.tar:$imported"
docker load -i "$staging/image.tar"
docker run --rm -i --network none "$imported" sha256sum --check - < "$target/assets-mjs.sha256"
mkdir "$staging/scanner-cache"
scan() {
  docker run --rm --user "$(id -u):$(id -g)" --mount "type=bind,src=$staging,dst=/scan" "$scanner" \
    image --cache-dir /scan/scanner-cache --input /scan/image.tar "$@"
}
scan --format spdx-json > "$target/image-sbom.spdx.json"
scan --no-progress --scanners vuln --severity HIGH,CRITICAL --format json > "$target/image-vulnerabilities.json"

scan_status=0
node "$root/scripts/qualification/scan-policy.mjs" "$target" "$mode" || scan_status=$?
case "$scan_status" in 0|3) ;; *) exit "$scan_status" ;; esac
node "$root/scripts/qualification/candidate.mjs" "$target" "$candidate_version"
node "$root/scripts/qualification/integrity.mjs" "$target/integrity.json" "$candidate_version"
if [ "$scan_status" -ne 0 ]; then
  printf 'Vulnerability gate blocked promotion. Inspect %s/scan-summary.json\n' "$target" >&2
  exit 1
fi
printf '\nQualification checks finished in %s mode. Publication requires independent approval.\n' "$mode"
