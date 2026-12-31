#!/usr/bin/env bash
set -euo pipefail
umask 077
mode="${1:-connect}"
if [[ "$mode" != connect && "$mode" != catalog ]]; then echo 'Usage: connect.sh [connect|catalog]' >&2; exit 2; fi
LAB=/srv/cogentia/work/siwc-personal-211
SOURCE=/srv/cogentia/repos/inseme/packages/magistral/pilots/siwc-local
# The existing config module loads the JHN Vault bootstrap inside this process.
# No API key, password prompt, or alternative credential store.
exec env -i HOME="$HOME" PATH=/usr/local/bin:/usr/bin:/bin node "$SOURCE/catalog-probe.mjs" "$mode" "$LAB/devkit" "$LAB/state"
