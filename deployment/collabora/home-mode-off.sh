#!/bin/sh
# Turn Collabora's home_mode off on this host (removes the 20 connections / 10 documents cap;
# CODE then shows its Welcome and Feedback popups), restart it, then run home-mode-check.sh.
# Usage: sh home-mode-off.sh [container]
# Handles the two ways a server sets it: --o:home_mode.enable=true in the compose file / .env
# (extra_params), or a coolwsd.xml bind-mounted from the host. Each edited file is backed up first.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
c=${1:-$(docker ps --format '{{.Names}} {{.Image}}' | grep -i -E 'collabora|coolwsd' | head -n1 | cut -d' ' -f1)}
if [ -z "$c" ] || ! docker inspect "$c" >/dev/null 2>&1; then
  echo "Collabora container not found. Pass its name: sh $0 <container>" >&2
  exit 2
fi

if sh "$here/home-mode-check.sh" "$c" >/dev/null; then
  echo "home_mode is already off on $c, nothing to change."
  sh "$here/home-mode-check.sh" "$c"
  exit 0
fi

label() { docker inspect -f "{{index .Config.Labels \"$1\"}}" "$c"; }
stamp=$(date +%Y%m%d%H%M%S)
# Rewrite in place (cat >) so a single-file bind mount keeps pointing at the same inode.
edit() { # file sed-expression
  cp "$1" "$1.bak-$stamp"
  sed "$2" "$1.bak-$stamp" > "$1.tmp-$stamp" && cat "$1.tmp-$stamp" > "$1" && rm "$1.tmp-$stamp"
  echo "Edited $1 (backup: $1.bak-$stamp)"
}

since=$(date -u +%Y-%m-%dT%H:%M:%SZ)
wd=$(label com.docker.compose.project.working_dir)
files=$(label com.docker.compose.project.config_files | tr ',' ' ')
svc=$(label com.docker.compose.service)
xml=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/etc/coolwsd/coolwsd.xml"}}{{.Source}}{{end}}{{end}}' "$c")

changed=
for f in $files ${wd:+$wd/.env}; do
  if [ -f "$f" ] && grep -q 'home_mode\.enable=true' "$f"; then
    edit "$f" 's/home_mode\.enable=true/home_mode.enable=false/g'
    changed=compose
  fi
done

if [ "$changed" = compose ]; then
  set -- ; for f in $files; do set -- "$@" -f "$f"; done
  docker compose --project-directory "$wd" "$@" up -d "$svc"
elif [ -n "$xml" ] && [ -f "$xml" ] && sed -n '/<home_mode>/,/<\/home_mode>/p' "$xml" | grep -q '>true</enable>'; then
  edit "$xml" '/<home_mode>/,/<\/home_mode>/ s|>true</enable>|>false</enable>|'
  docker restart "$c" >/dev/null
else
  echo "home_mode is on, but not set in the compose files, .env or a mounted coolwsd.xml of $c." >&2
  echo "Look for it with: docker inspect $c   (Env, Args, Mounts). Nothing was changed." >&2
  exit 1
fi

echo "Waiting for Collabora to start..."
i=0
until docker logs --since "$since" "$c" 2>&1 | grep -q 'Maximum concurrent client Connections limit'; do
  i=$((i + 1)); [ "$i" -gt 60 ] && { echo "Collabora did not log its limits within 3 minutes; check: docker logs $c" >&2; exit 1; }
  sleep 3
done
sh "$here/home-mode-check.sh" "$c"
