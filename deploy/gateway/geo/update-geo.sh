#!/usr/bin/env bash
# Builds geo/allowed.conf: the address ranges of the allowed countries, from
# DB-IP's free «IP to Country Lite» database (CC BY 4.0, attribution in the
# app's legal notice). Run monthly from cron; reloads the gateway if it changed.
#
#   ./update-geo.sh            # countries from GT_COUNTRIES or ES VE
#   GT_COUNTRIES="ES VE PT" ./update-geo.sh
set -euo pipefail
cd "$(dirname "$0")"
COUNTRIES="${GT_COUNTRIES:-ES VE}"
MONTH="$(date -u +%Y-%m)"
URL="https://download.db-ip.com/free/dbip-country-lite-${MONTH}.csv.gz"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

curl -fsSL --max-time 120 "$URL" -o "$TMP/db.csv.gz"
gunzip -c "$TMP/db.csv.gz" > "$TMP/db.csv"
python3 - "$TMP/db.csv" "$TMP/allowed.conf" $COUNTRIES <<'PY'
import csv, ipaddress, sys
src, out, *countries = sys.argv[1:]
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
with open(out, "w") as f:
    f.write(f"# Generated {sys.argv[0]} from DB-IP Lite (CC BY 4.0). Countries: {' '.join(sorted(wanted))}\n")
    f.write("\n".join(lines) + "\n")
print(f"{len(lines)} ranges for {' '.join(sorted(wanted))}")
PY
if ! cmp -s "$TMP/allowed.conf" allowed.conf; then
  cp "$TMP/allowed.conf" allowed.conf
  docker compose -f ../compose.yaml exec -T gateway nginx -t && docker compose -f ../compose.yaml exec -T gateway nginx -s reload
fi
