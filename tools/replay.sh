#!/bin/sh
# Car-like replay: the rig pinned to one core with a busy loop beside it (the car's cores are busy: load 17-25 on 4).
# ./tools/replay.sh [out.json]
cd "$(dirname "$0")/.."
taskset -c 1 sh -c 'while :; do :; done' & HOG=$!
taskset -c 1 node tools/replay_carlyrics.js --songs 12 ${1:+--json "$1"}
kill $HOG 2>/dev/null
