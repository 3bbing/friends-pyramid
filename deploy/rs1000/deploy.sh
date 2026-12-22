#!/usr/bin/env bash
# Friends Pyramid auf rs1000 starten und stoppen. Laeuft auf dem Server selbst.
#   ./deploy/rs1000/deploy.sh up       Code holen, bauen, starten, pruefen
#   ./deploy/rs1000/deploy.sh down     stoppen (Partien bleiben im Volume)
#   ./deploy/rs1000/deploy.sh status   Container und Gesundheit
#   ./deploy/rs1000/deploy.sh logs     letzte Logzeilen
#   ./deploy/rs1000/deploy.sh caddy    Vhost in /etc/caddy/Caddyfile eintragen, falls er fehlt
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
BRANCH="${BRANCH:-feat/rewrite}"
PORT="${PYRAMID_PORT:-8750}"
HOST="pyramid.duogo.de"
SUDO=""; [ "$(id -u)" -ne 0 ] && SUDO="sudo"
compose() { $SUDO env PYRAMID_PORT="$PORT" docker compose -f "$HERE/compose.yml" "$@"; }

health() {
  for _ in $(seq 1 30); do
    if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then echo "lokal: ok"; return 0; fi
    sleep 1
  done
  echo "lokal: keine Antwort auf 127.0.0.1:$PORT" >&2; return 1
}

check_caddy() {
  if grep -q "^$HOST" /etc/caddy/Caddyfile 2>/dev/null; then
    curl -fsS "https://$HOST/api/health" >/dev/null 2>&1 && echo "https://$HOST: ok" || echo "https://$HOST: noch keine Antwort (Zertifikat braucht beim ersten Mal ein paar Sekunden)"
  else
    echo "Hinweis: $HOST fehlt in /etc/caddy/Caddyfile. Einmalig: $0 caddy"
  fi
}

case "${1:-}" in
  up)
    git -C "$REPO" fetch --quiet origin "$BRANCH"
    git -C "$REPO" checkout --quiet "$BRANCH"
    git -C "$REPO" pull --quiet --ff-only origin "$BRANCH"
    echo "Stand: $(git -C "$REPO" log -1 --format='%h %s')"
    compose up -d --build
    health
    check_caddy
    ;;
  down)
    compose down
    echo "gestoppt. https://$HOST antwortet jetzt mit 502, die Datenbank bleibt erhalten."
    ;;
  status)
    compose ps
    health || true
    check_caddy
    ;;
  logs)
    compose logs --tail "${2:-50}"
    ;;
  caddy)
    if grep -q "^$HOST" /etc/caddy/Caddyfile; then echo "$HOST steht schon drin."; exit 0; fi
    $SUDO cp /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.bak.$(date +%Y%m%d%H%M%S)"
    { echo; cat "$HERE/Caddyfile"; } | $SUDO tee -a /etc/caddy/Caddyfile >/dev/null
    $SUDO caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
    $SUDO systemctl reload caddy
    echo "$HOST eingetragen. Den Block auch im Cockpit unter deploy/rs1000/Caddyfile nachziehen."
    ;;
  *)
    sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
