#!/bin/sh
set -eu

root=$(cd "$(dirname "$0")/../.." && pwd)
destination=$(cd "$1" && pwd)
staging=$(mktemp -d)
trap 'rm -rf "$staging"' EXIT

cp "$root/scripts/qualification/fixture-package.json" "$staging/package.json"
cp "$root/LICENSE" "$staging/LICENSE"
cp -R "$root/examples/framework-probes/handlers/local-proof" "$staging/"
cp "$root/examples/framework-probes/handlers/trace.cjs" "$staging/"
cat > "$staging/NOTICE" <<'NOTICE'
Next Infra qualification fixture
Original work licensed under Apache License, Version 2.0.
The package includes the original local-proof cache adapter and trace helper.
Third-party dependencies are installed separately. See the candidate SBOM and license inventory.
NOTICE
(cd "$staging" && npm pack --ignore-scripts --cache "$staging/cache" --pack-destination "$destination")
name=$(node -p "const p = require(process.argv[1]); p.name + '-' + p.version" "$staging/package.json")
mv "$destination/$name.tgz" "$destination/runtime.tgz"
