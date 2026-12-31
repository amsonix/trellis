#!/bin/sh
# Run via limactl shell in the disposable Alpine guest only.
set -eu
test "$(uname -s)" = Linux
test "$(uname -m)" = aarch64
test -z "${SSH_AUTH_SOCK:-}"
awk '$3 ~ /^(virtiofs|9p|fuse[.]sshfs)$/ { exit 1 }' /proc/mounts
cd "$(mktemp -d)"
env -i PATH=/usr/bin:/bin HOME="$PWD" node -e '
  const fs = require("node:fs");
  const path = require("node:path");
  for (const [name, data] of Object.entries(JSON.parse(fs.readFileSync(0, "utf8")))) {
    if (!name.split("/").every(part => /^[a-zA-Z0-9][a-zA-Z0-9.-]*$/.test(part))) throw new Error("Invalid filename");
    fs.mkdirSync(path.dirname(name), {recursive: true});
    fs.writeFileSync(name, data, {flag: "wx"});
  }
'
exec env -i PATH=/usr/bin:/bin HOME="$PWD" node examples/local-cluster.mjs --check
