#!/bin/sh
# px.c -> apps/aref_carlyrics/art/px_wasm.js (needs clang and lld with the wasm32 target: apt install clang lld)
set -e
cd "$(dirname "$0")"
clang --target=wasm32 -O3 -ffast-math -nostdlib -ffreestanding -fno-builtin-memcpy -fno-builtin-memset -Iinc -Wno-everything \
  -Wl,--no-entry -Wl,--strip-all -Wl,-z,stack-size=131072 -Wl,--initial-memory=16777216 -o /tmp/px.wasm px.c
python3 - <<'PY'
import base64, hashlib
b = open('/tmp/px.wasm', 'rb').read()
open('../../apps/aref_carlyrics/art/px_wasm.js', 'w').write("'use strict';\n// Built by tools/px/build.sh from tools/px/px.c (WebAssembly, base64). Don't edit.\nmodule.exports = '" + base64.b64encode(b).decode() + "';\n")
print('px.wasm', len(b), 'bytes', hashlib.sha1(b).hexdigest()[:10])
PY
