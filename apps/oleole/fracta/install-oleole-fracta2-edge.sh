#!/usr/bin/env bash
# Persistent Fracta2 publication for Olé Olé.
# Intended for the protected/root deployment path; dry-run unless --apply.
set -Eeuo pipefail

ROOT=/srv/cogentia/repos/inseme
SRC="$ROOT/apps/oleole/fracta/oleole.caddy.candidate"
DEST=/etc/caddy/fracta2-edge-https/oleole.caddy
CADDY=/etc/caddy/Caddyfile

[[ -r "$SRC" ]] || { echo "missing candidate: $SRC" >&2; exit 2; }
[[ -r "$CADDY" ]] || { echo "missing Caddyfile: $CADDY" >&2; exit 2; }
[[ -d "$(dirname "$DEST")" ]] || { echo "missing edge directory" >&2; exit 2; }

if [[ "${1:-}" != --apply ]]; then
  echo "PREFLIGHT_OK: candidate ready at $SRC"
  echo "APPLY: sudo bash $0 --apply"
  exit 0
fi

[[ "$(id -u)" -eq 0 ]] || { echo "ERROR: root required" >&2; exit 1; }
[[ ! -e "$DEST" ]] || { echo "ERROR: destination already exists; reconcile first: $DEST" >&2; exit 2; }

backup=$(mktemp /etc/caddy/Caddyfile.oleole-backup.XXXXXX)
cp -a "$CADDY" "$backup"
rollback() {
  cp -a "$backup" "$CADDY" 2>/dev/null || true
  rm -f "$DEST" 2>/dev/null || true
  systemctl reload caddy >/dev/null 2>&1 || true
}
trap rollback ERR

install -m 0644 "$SRC" "$DEST"
caddy validate --config "$CADDY" --adapter caddyfile >/dev/null
systemctl reload caddy
sleep 1
[[ "$(systemctl is-active caddy)" == active ]] || { echo 'ERROR: caddy inactive' >&2; exit 1; }

code=$(curl -ksS -o /dev/null -m 15 -w '%{http_code}' https://oleole.acorsica.org/ || true)
[[ "$code" == 200 ]] || { echo "ERROR: public HTTPS smoke returned $code" >&2; exit 1; }
api=$(curl -ksS -o /dev/null -m 15 -w '%{http_code}' https://oleole.acorsica.org/api/oleole/health || true)
[[ "$api" == 200 ]] || { echo "ERROR: public API smoke returned $api" >&2; exit 1; }

trap - ERR
rm -f "$backup"
echo "INSTALLED: $DEST"
echo "SMOKE: HTTPS=$code API=$api"
