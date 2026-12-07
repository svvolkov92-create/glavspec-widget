#!/usr/bin/env bash
# 4.42: the root updater of the Сервер Пульта (installed as /usr/local/sbin/pult-update by install-pult-server.sh).
#   pult-update request   — the GIP pressed «Обновить сервер сейчас» (systemd: pult-update.path sees the request file)
#   pult-update nightly   — every night at 03:30 (pult-update-nightly.timer), only when «обновлять сервер ночью» is on
# The new server was downloaded and checked by the server itself (server/update-hub.js); here it is checked again as
# root (server/verify-update.js) — the `pult` user could have written anything into its data folder.
# Then: a copy of the base, the installer of the new version (a re-run of the installer is an update), a check that
# it answers; when it does not — the old program, the old base and the old settings come back.
set -uo pipefail
APP=/opt/pult-server
MODE="${1:-request}"
DATA=$(node -e "process.stdout.write(require('$APP/config.json').dataDir || '/var/lib/pult')" 2>/dev/null || echo /var/lib/pult)
UPD="$DATA/updates"
REQ="$UPD/server-request.json"
WORK=/var/lib/pult-update
LOCK=/run/pult-update.lock

exec 9>"$LOCK"
flock -w 1800 9 || { echo "Другое обновление не закончилось за 30 минут."; exit 1; }

current=$(sed -n "s/^const VERSION = '\([0-9.]*\)';.*/\1/p" "$APP/pult-server.js" | head -1)
# 4.45: root never writes into the service's folder by name — a link put there by the service would make root
# overwrite (and hand over) any file of the system. A file is made in root's own folder, given to `pult` and moved
# in: a rename replaces whatever is at that name, it does not follow a link.
give() { # give <file in $WORK> <name in $UPD>
  [ -f "$1" ] || return 0
  local tmp="$WORK/.give.$$"
  cp "$1" "$tmp" && chown pult:pult "$tmp" && chmod 0640 "$tmp" && mv -fT "$tmp" "$UPD/$2"
}
status() { # status <true|false> <version> <message>
  mkdir -p "$WORK" && chmod 700 "$WORK"
  node -e '
    const [ok, version, message, file, from] = process.argv.slice(1);
    require("fs").writeFileSync(file, JSON.stringify({ ok: ok === "true", version, from, message, at: new Date().toISOString() }, null, 1));
  ' "$1" "$2" "$3" "$WORK/server-status.json" "$current"
  give "$WORK/server-status.json" server-status.json || true
  echo "$3"
}

[ -f "$UPD/server/next.json" ] || { rm -f "$REQ"; exit 0; }
case "$MODE" in
  request) [ -f "$REQ" ] || exit 0 ;;
  nightly) node -e "process.exit(JSON.parse(require('fs').readFileSync('$DATA/update.json','utf8')).autoServer ? 0 : 1)" 2>/dev/null || exit 0 ;;
  *) echo "pult-update request|nightly"; exit 2 ;;
esac
rm -f "$REQ"

rm -rf "$WORK" && mkdir -p "$WORK" && chmod 700 "$WORK"
if ! version=$(node "$APP/verify-update.js" "$UPD" "$WORK" "$current" 2>"$WORK/verify.err"); then
  status false "$current" "Новая версия не поставлена: $(cat "$WORK/verify.err")"
  exit 1
fi

# What comes back if the new version does not start: the program, the base, the service and Caddy settings.
cp -a "$APP" "$WORK/app"
cp -a /etc/systemd/system/pult-server.service "$WORK/" 2>/dev/null || true
cp -a /etc/caddy/Caddyfile "$WORK/" 2>/dev/null || true
systemctl stop pult-server
SAVE="$DATA/backups/before-update-$version"
mkdir -p "$SAVE"
for f in data.sqlite data.sqlite-wal data.sqlite-shm accounts.json; do [ -f "$DATA/$f" ] && cp -a "$DATA/$f" "$SAVE/"; done
chown -R pult:pult "$SAVE"

echo "Ставлю Сервер Пульта $version (сейчас $current)…"
if bash "$WORK/pkg.sh" >"$WORK/install.log" 2>&1 && curl -fsS --max-time 5 http://127.0.0.1:8090/healthz >/dev/null 2>&1; then
  status true "$version" "Сервер обновлён: $current → $version."
  give "$WORK/install.log" server-install.log || true
  rm -rf "$WORK/app"
  exit 0
fi

echo "Новая версия не запустилась — возвращаю $current."
systemctl stop pult-server 2>/dev/null || true
rm -rf "$APP" && cp -a "$WORK/app" "$APP"
[ -f "$WORK/pult-server.service" ] && cp -a "$WORK/pult-server.service" /etc/systemd/system/
[ -f "$WORK/Caddyfile" ] && cp -a "$WORK/Caddyfile" /etc/caddy/ && systemctl reload caddy 2>/dev/null
for f in data.sqlite data.sqlite-wal data.sqlite-shm accounts.json; do rm -f "$DATA/$f"; [ -f "$SAVE/$f" ] && cp -a "$SAVE/$f" "$DATA/"; done
chown -R pult:pult "$DATA"
systemctl daemon-reload
systemctl start pult-server
give "$WORK/install.log" server-install.log || true
status false "$current" "Версия $version не запустилась — вернул $current, база как была до обновления. Подробности: $UPD/server-install.log"
exit 1
