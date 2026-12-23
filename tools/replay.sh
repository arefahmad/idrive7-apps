#!/bin/sh
# Car-like replay: the rig pinned to one core with a busy loop beside it (the car's cores are busy: load 17-25 on 4).
# ./tools/replay.sh [out.json]
# (Dec 21: the core is one this container may use, the last of them; core 1 was hard-coded and stopped existing)
cd "$(dirname "$0")/.."
CPU=$(python3 -c 'import os; print(sorted(os.sched_getaffinity(0))[-1])' 2>/dev/null || echo 0)
taskset -c "$CPU" sh -c 'while :; do :; done' & HOG=$!
taskset -c "$CPU" node tools/replay_carlyrics.js --songs 12 ${1:+--json "$1"}
kill $HOG 2>/dev/null
