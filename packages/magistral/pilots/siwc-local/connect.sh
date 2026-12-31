#!/usr/bin/env bash
set -euo pipefail
umask 077
HERE="$(cd -- "$(dirname -- "$0")" && pwd)"
mode="${1:-connect}"
if [[ "$mode" != connect && "$mode" != catalog ]]; then echo 'Usage: connect.sh [connect|catalog]' >&2; exit 2; fi
state="$HERE/state"
read -r -s -p 'Phrase secrète locale de Cogentia (à conserver, ne pas transmettre) : ' pass </dev/tty
printf '\n' >/dev/tty
if [[ ! -e "$state/salt" ]]; then
  read -r -s -p 'Confirmez cette phrase secrète : ' confirmation </dev/tty
  printf '\n' >/dev/tty
  if [[ "$pass" != "$confirmation" ]]; then echo 'Les phrases ne correspondent pas.' >&2; exit 2; fi
  unset confirmation
fi
# Only a pipe, never a command argument, environment variable or log.
printf '%s' "$pass" | env -i HOME="$HOME" PATH=/usr/local/bin:/usr/bin:/bin node "$HERE/catalog-probe.mjs" "$mode" "$HERE/devkit" "$state"
unset pass
