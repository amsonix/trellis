# Local cluster in a disposable Linux VM

From a trusted Trellis checkout on Apple Silicon macOS with Virtualization.framework,
Node.js 20+ and Lima 2.3.2 on PATH, run

    node examples/cluster-isolation/run.mjs

The VM requests two CPUs, 2 GiB RAM and a sparse 6 GiB disk. Allow several minutes
for first boot. Network access is needed for Alpine Linux 3.23.8 and signed APK
packages (Node.js, Git and OpenSSL). The base image SHA-512 is pinned in
[alpine.yaml](alpine.yaml) from [Lima's image manifest](https://github.com/lima-vm/lima/blob/v2.3.2/templates/_images/alpine-3.23.yaml). APK versions can change within the release branch.
An existing matching qcow2 file can be passed with --image /path/to/alpine.qcow2.
The local image option still needs network access inside the VM for provisioning.

## Without a global Lima install

Run this subshell from the checkout. It downloads the official [Lima 2.3.2 Darwin arm64 release](https://github.com/lima-vm/lima/releases/tag/v2.3.2), checks its SHA-256 and uses only the extracted copy.

    (
      set -eu
      tools=$(mktemp -d /tmp/trellis-tools.XXXXXXXX)
      echo "Temporary Lima tools in $tools"
      curl --fail --location --retry 2 --output "$tools/lima.tar.gz" \
        https://github.com/lima-vm/lima/releases/download/v2.3.2/lima-2.3.2-Darwin-arm64.tar.gz
      echo "40fcf4757d218735382c25ac69b82eb6cff87e85f55eb476352372080d92cf51  $tools/lima.tar.gz" | shasum -a 256 -c -
      tar -xzf "$tools/lima.tar.gz" -C "$tools"
      node examples/cluster-isolation/run.mjs --limactl "$tools/bin/limactl"
      rm -r "$tools"
    )

## What is checked

The runner creates a private Lima home under /tmp, disables shared directories,
SSH agent forwarding, user key loading, proxy propagation and application port
forwarding. Lima generates an ephemeral key for its own SSH connection. The
launcher sends only the explicit source manifest in [run.mjs](run.mjs) over stdin.
It refuses symlinks and files with multiple hard links. Keep that manifest current
when adding imports to the example. Only use reviewed source files without embedded
credentials. There is no host board, checkout mount, model profile or global Git
configuration in the exercise. The guest has network access.

[guest.sh](guest.sh) checks the guest architecture, forwarding and shared mounts,
then runs the synthetic cluster with a fresh HOME and an empty environment except
for HOME and PATH. The guest command is

    node examples/local-cluster.mjs --check

Success requires exit zero, a single JSON receipt confirming three Workers, three
completed tasks and zero model calls, and successful cleanup. The launcher prints
only those counts, the success flag and the VM type. Missing tools, an unavailable
VM, invalid images, failed commands and incomplete receipts fail the check.
There is no fallback to an unisolated run.

This exercises one center and three Worker processes inside **one** Linux VM.
Their network path stays on guest loopback. It does not establish physical host
separation, independent Worker OS boundaries, cross-machine connectivity or
recovery from physical host loss. No live model is invoked.

## Cleanup

On success or ordinary failure the launcher deletes only its temporary VM and
scratch directory. If cleanup fails or the launcher is killed, use the exact
scratch path printed on stderr at startup. Inspect the instance first. Substitute
the extracted limactl path if necessary. Never target the default Lima home.

    scratch=/tmp/trellis-vm-REPLACE_WITH_PRINTED_SUFFIX
    LIMA_HOME="$scratch/vms" limactl list
    LIMA_HOME="$scratch/vms" limactl delete --force cluster

After verifying that the VM is gone, remove only that scratch directory and any
private tool directory left by the optional download step. The runner never removes
a separately supplied image or Lima executable.

The offline regression suite uses stubs and temporary files. It does not boot a VM.

    node --test test/cluster-isolation.test.mjs
