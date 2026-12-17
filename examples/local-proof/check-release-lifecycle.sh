#!/bin/sh
set -eu

lab=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
project=next-infra-d03-$$
compose() {
  docker compose --project-name "$project" --file "$lab/compose.yaml" --file "$lab/compose.release.yaml" "$@"
}
out=${LOCAL_PROOF_OUT:-"$lab/evidence/$project"}
mkdir -p "$out"
out=$(CDPATH= cd -- "$out" && pwd)

cleanup() {
  result=$?
  trap - EXIT
  compose logs --no-color > "$out/compose.log" || true
  compose down --volumes || true
  docker image rm "$project-workspace" "$project-shared" "$project-release-b" >/dev/null 2>&1 || true
  printf 'Evidence: %s\n' "$out"
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
compose build origin a release-b
compose up --wait --no-build a b release-b release-b-peer unrelated gateway maintenance
compose run --rm -T --no-deps --entrypoint node checks examples/local-proof/check-release-lifecycle.mjs prepare > "$out/before-cleanup.json"
docker image inspect "$project-shared" "$project-release-b" --format '{{.Id}}' > "$out/initial-image-ids.txt"
docker inspect --format '{{.Name}} {{.Image}} {{.RestartCount}}' $(compose ps -q a b release-b release-b-peer unrelated) > "$out/replicas.txt"
[ "$(sort -u "$out/initial-image-ids.txt" | wc -l | tr -d ' ')" = 2 ]
# No operator CLI process runs during this interval.
sleep 4
compose run --rm -T --no-deps --entrypoint node checks examples/local-proof/check-release-lifecycle.mjs verify "$(cat "$out/before-cleanup.json")" > "$out/after-cleanup.json"
docker image inspect "$project-shared" "$project-release-b" --format '{{.Id}}' > "$out/final-image-ids.txt"
cmp "$out/initial-image-ids.txt" "$out/final-image-ids.txt"
