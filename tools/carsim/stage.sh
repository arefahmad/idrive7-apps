#!/bin/sh
# Car simulator: Car Lyrics and Car Hub built as for the car and laid out as installed (oap_<n>/source/javascript, data/ ...),
# with the BMW stand-ins (stubs/) where BMW's own modules go, and Aref's settings, lyrics and covers from the last car sync.
#   stage.sh <repo tree> <out dir>
set -e
SRC=$(cd "$1" && pwd); OUT=$2; HERE=$(cd "$(dirname "$0")" && pwd); LOGS=/opt/carlogs/latest/apps; B=$(mktemp -d /tmp/carsim-build.XXXX)
trap 'rm -rf "$B"' EXIT
mkdir -p "$B/oap-sdk"; cp -r "$SRC/apps" "$SRC/kit" "$SRC/mgu-repo.json" "$B/"; cp "$HERE"/stubs/oap-sdk/* "$B/oap-sdk/"
(cd "$B" && python3 kit/tools/build.py aref_carlyrics aref_hub > build.log 2>&1) || { tail -5 "$B/build.log"; exit 1; }
rm -rf "$OUT"; mkdir -p "$OUT"
for A in aref_carlyrics aref_hub; do
  cp -r "$B/dist/$A" "$OUT/$A"; D=$OUT/$A
  mkdir -p "$D/data" "$D/source/node_modules/someip" "$D/source/node_modules/oap-sdk" "$D/someipInterfaces" "$D/rhmiData/resources"
  cp "$HERE"/stubs/oap-sdk/* "$D/source/node_modules/oap-sdk/"; cp "$HERE"/stubs/someip/* "$D/source/node_modules/someip/"
  [ -d "$LOGS/$A" ] && (cd "$LOGS/$A" && find . -type f ! -name '*.log*' ! -name '*.txt' | tar cf - -T -) | tar xf - -C "$D/data" || true
done
P=/opt/ai-stack/car_media/pack
mkdir -p "$OUT/aref_carlyrics/data/covers" "$OUT/aref_hub/data/aref_eta/covers"
python3 - "$OUT" <<'PY'
import json, os, sys
c = json.load(open('/opt/src/ref/car-catalog.json'))
for a in ('aref_carlyrics', 'aref_hub'):
    d = os.path.join(sys.argv[1], a, 'someipInterfaces')
    for n in c['interfaces']:
        if not any(k in n for k in ('mediaplayer', 'hmimediastate', 'carplay', 'commandinterface', 'vehicle', 'navigation', 'kombi', 'Kombi', 'FES', 'CDS', 'light', 'Light', 'doors', 'Doors')): continue
        json.dump(dict(c['interfaces'][n], name=n, instances=c['instanceIDs'].get(n, {})), open(os.path.join(d, n.replace('.', '_') + '.json'), 'w'))
PY
echo "staged $OUT: $(ls "$OUT")"
