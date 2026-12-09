#!/bin/sh
# Show whether Collabora's home_mode is on (20 connections / 10 documents cap) on this host.
# Usage: sh home-mode-check.sh [container]   (default: the running container whose name or image mentions collabora)
# Exit: 0 = no cap (home_mode off), 1 = capped (home_mode on), 2 = container not found / unknown.
set -u

c=${1:-$(docker ps --format '{{.Names}} {{.Image}}' | grep -i -E 'collabora|coolwsd' | head -n1 | cut -d' ' -f1)}
if [ -z "$c" ] || ! docker inspect "$c" >/dev/null 2>&1; then
  echo "Collabora container not found. Pass its name: sh $0 <container>" >&2
  exit 2
fi
echo "Container : $c"

params=$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$c" | grep '^extra_params=' || true)
echo "Setting   : $(echo "$params" | grep -o 'home_mode\.enable=[a-z]*' || echo 'home_mode not in extra_params')"

# The limits coolwsd logged on its latest start are the real answer, whatever set them.
docs=$(docker logs "$c" 2>&1 | grep -o 'Maximum concurrent open Documents limit: [0-9]*' | tail -n1 | grep -o '[0-9]*$')
conns=$(docker logs "$c" 2>&1 | grep -o 'Maximum concurrent client Connections limit: [0-9]*' | tail -n1 | grep -o '[0-9]*$')
echo "Documents : ${docs:-unknown}"
echo "Connections: ${conns:-unknown}"

if [ -z "$docs" ] || [ -z "$conns" ]; then
  echo "Result    : UNKNOWN (limits not in the logs; logs may have rotated, restart the container and run again)"
  exit 2
elif [ "$docs" -le 10 ] || [ "$conns" -le 20 ]; then
  echo "Result    : home_mode ON, capped at $conns connections / $docs documents"
  exit 1
fi
echo "Result    : home_mode OFF, no 20/10 cap (Welcome and Feedback popups are shown)"
