#!/usr/bin/env bash
# Deny list for scanners (OWASP OAT-014): an address with more than LIMIT
# requests for paths that do not exist (404) in the last WINDOW minutes of the
# gateway's log is kept out for 24 h. Run every 5 minutes from cron.
# Tailnet and Docker addresses are never listed. Reloads nginx only on change.
# Only 404s count: an expired 5-minute token makes the app send dozens of
# 403s at once before it refreshes, and those must never list a real user.
set -euo pipefail
cd "$(dirname "$0")"
LIMIT="${GT_DENY_LIMIT:-30}"
WINDOW="${GT_DENY_WINDOW:-10}"
STATE=state.tsv          # address <TAB> listed-until (epoch)
touch "$STATE"
now=$(date +%s)
# Compose file of the stack that owns this gateway. In this repo the gateway
# lives at deploy/gateway/, so ../compose.yaml; on luigi the same tree is
# copied under /opt/docker/cattrainer-prod/gateway/, so ../../compose.yaml.
COMPOSE_FILE="${GT_COMPOSE_FILE:-../compose.yaml}"

docker compose -f "$COMPOSE_FILE" logs --no-log-prefix --since "${WINDOW}m" gateway 2>/dev/null \
  | python3 -c '
import json, sys, collections, ipaddress
limit = int(sys.argv[1])
safe = [ipaddress.ip_network(n) for n in ("127.0.0.0/8", "172.16.0.0/12", "100.64.0.0/10")]
bad = collections.Counter()
for line in sys.stdin:
    try:
        e = json.loads(line)
    except ValueError:
        continue
    if e.get("status") == 404:
        bad[e.get("client_ip", "")] += 1
for ip, n in bad.items():
    try:
        addr = ipaddress.ip_address(ip)
    except ValueError:
        continue
    if n > limit and not any(addr in s for s in safe):
        print(ip)
' "$LIMIT" | while read -r ip; do
  grep -q "^${ip}	" "$STATE" || printf '%s\t%s\n' "$ip" $((now + 86400)) >> "$STATE"
done

# Drop expired entries, then write the nginx file.
awk -v now="$now" -F'\t' '$2 > now' "$STATE" > "$STATE.new" && mv "$STATE.new" "$STATE"
{ echo "# Rewritten by update-deny.sh at $(date -u +%FT%TZ)"; awk -F'\t' '{print $1" 1;"}' "$STATE"; } > denied.conf.new
if ! cmp -s <(grep -v '^#' denied.conf.new) <(grep -v '^#' denied.conf); then
  mv denied.conf.new denied.conf
  docker compose -f "$COMPOSE_FILE" exec -T gateway nginx -t && docker compose -f "$COMPOSE_FILE" exec -T gateway nginx -s reload
  echo "Deny list: $(grep -vc '^#' denied.conf) addresses"
else
  rm denied.conf.new
fi
