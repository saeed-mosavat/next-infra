#!/bin/sh
set -eu

lab=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
compose() { docker compose --file "$lab/compose.yaml" "$@"; }
interactive() { compose --file "$lab/compose.loopback.yaml" "$@"; }

case "${1:-}" in
  up)
    interactive build origin native a
    interactive up --wait --no-build
    interactive port gateway 8080
    ;;
  test)
    project="next-infra-local-proof-test-$$"
    with_test() { compose --project-name "$project" "$@"; }
    cleanup() {
      with_test --profile join --profile checks down --volumes
      for image in workspace native shared; do
        if docker image inspect "$project-$image" >/dev/null 2>&1; then
          docker image rm "$project-$image" >/dev/null
        fi
      done
    }
    trap cleanup EXIT
    trap 'exit 130' INT
    trap 'exit 143' TERM
    out=${LOCAL_PROOF_OUT:-"$lab/evidence/$project"}
    mkdir -p "$out"
    out=$(CDPATH= cd -- "$out" && pwd)
    : > "$out/after-join.json"
    : > "$out/handler.json"
    start=$(date +%s)
    with_test build origin native a
    built=$(date +%s)
    with_test up --no-build --wait
    ready=$(date +%s)
    printf '{"buildSeconds":%s,"startAndReadySeconds":%s}\n' "$((built - start))" "$((ready - built))" > "$out/routine.json"
    if with_test run --rm -T checks before-join > "$out/before-join.json" &&
      with_test up --no-build --wait c &&
      with_test run --rm -T checks after-join > "$out/after-join.json"; then
      result=0
    else
      result=1
    fi
    with_test logs --no-color > "$out/compose.log"
    if [ "$result" -eq 0 ]; then
      with_test run --rm -T --no-deps --entrypoint node -v "$out:/evidence:ro" checks examples/local-proof/logs.mjs > "$out/handler.json" || result=1
    fi
    docker inspect --format '{{.Name}} {{.Image}} {{.RestartCount}}' $(with_test ps -q a b c) > "$out/replicas.txt"
    [ "$(awk '$3 != 0 {count++} END {print count+0}' "$out/replicas.txt")" -eq 0 ] || result=1
    [ "$(awk '{print $2}' "$out/replicas.txt" | sort -u | wc -l)" -eq 1 ] || result=1
    docker network inspect "${project}_default" --format '{{.Internal}}' > "$out/internal-network.txt"
    [ "$(cat "$out/internal-network.txt")" = true ] || result=1
    printf 'Evidence: %s\n' "$out"
    exit "$result"
    ;;
  down) interactive down --volumes ;;
  *) printf 'Usage: %s up|test|down\n' "$0" >&2; exit 2 ;;
esac
