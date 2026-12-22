#!/usr/bin/env bash
# Builds geo/allowed.conf: the address ranges of the allowed countries, from
# DB-IP's free «IP to Country Lite» database (CC BY 4.0, attribution in the
# app's legal notice), plus the iCloud Private Relay egress ranges that Apple
# places in those countries (DB-IP lists them under the CDN's country, often
# US, so an iPhone in Caracas or Madrid would otherwise get 403).
# Run monthly from cron; reloads the gateway if it changed.
#
#   ./update-geo.sh            # countries from GT_COUNTRIES or ES VE
#   GT_COUNTRIES="ES VE PT" ./update-geo.sh
set -euo pipefail
cd "$(dirname "$0")"
# Compose file of the stack that owns this gateway (see deny/update-deny.sh).
COMPOSE_FILE="${GT_COMPOSE_FILE:-../compose.yaml}"
COUNTRIES="${GT_COUNTRIES:-ES VE}"
MONTH="$(date -u +%Y-%m)"
URL="https://download.db-ip.com/free/dbip-country-lite-${MONTH}.csv.gz"
RELAY_URL="https://mask-api.icloud.com/egress-ip-ranges.csv"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

curl -fsSL --max-time 120 "$URL" -o "$TMP/db.csv.gz"
gunzip -c "$TMP/db.csv.gz" > "$TMP/db.csv"
# The relay list is optional: if Apple's file cannot be fetched, keep going
# with DB-IP alone rather than leave the old list in place for a month.
if ! curl -fsSL --max-time 180 "$RELAY_URL" -o "$TMP/relay.csv"; then
  echo "WARN: could not fetch $RELAY_URL; building from DB-IP only" >&2
  : > "$TMP/relay.csv"
fi
python3 - "$TMP/db.csv" "$TMP/relay.csv" "$TMP/allowed.conf" $COUNTRIES <<'PY'
import csv, ipaddress, sys
src, relay, out, *countries = sys.argv[1:]
wanted = set(countries)
lines = []
with open(src, newline="") as f:
    for first, last, cc in csv.reader(f):
        if cc not in wanted:
            continue
        a, b = ipaddress.ip_address(first), ipaddress.ip_address(last)
        for net in ipaddress.summarize_address_range(a, b):
            lines.append(f"{net} 1;")
if len(lines) < 100:
    sys.exit(f"Too few ranges ({len(lines)}): refusing to write a filter that would lock everyone out")
dbip = len(lines)
# Apple's egress list: prefix,country,region,city,
relay_nets = []
with open(relay, newline="") as f:
    for row in csv.reader(f):
        if len(row) < 2 or row[1] not in wanted:
            continue
        try:
            relay_nets.append(ipaddress.ip_network(row[0], strict=False))
        except ValueError:
            continue
relay_lines = [f"{n} 1;" for n in ipaddress.collapse_addresses([n for n in relay_nets if n.version == 4])]
relay_lines += [f"{n} 1;" for n in ipaddress.collapse_addresses([n for n in relay_nets if n.version == 6])]
seen = set(lines)
relay_lines = [l for l in relay_lines if l not in seen]  # nginx warns on exact duplicates
with open(out, "w") as f:
    f.write(f"# Generated {sys.argv[0]} from DB-IP Lite (CC BY 4.0) + iCloud Private Relay egress. Countries: {' '.join(sorted(wanted))}\n")
    f.write("\n".join(lines) + "\n")
    if relay_lines:
        f.write("# iCloud Private Relay egress ranges (Apple) for the same countries\n")
        f.write("\n".join(relay_lines) + "\n")
print(f"{dbip} DB-IP ranges + {len(relay_lines)} Private Relay ranges for {' '.join(sorted(wanted))}")
PY
if ! cmp -s "$TMP/allowed.conf" allowed.conf; then
  cp "$TMP/allowed.conf" allowed.conf
  docker compose -f "$COMPOSE_FILE" exec -T gateway nginx -t && docker compose -f "$COMPOSE_FILE" exec -T gateway nginx -s reload
fi
