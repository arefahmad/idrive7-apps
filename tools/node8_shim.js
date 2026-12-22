'use strict';
// For running the rig on the car's own Node (8.16.2): the few newer calls the tools use (never the apps: those must run
// on Node 8 as they are). node -r ./tools/node8_shim.js tools/replay_carlyrics.js
const fs = require('fs'), path = require('path');
if (/^v[89]\./.test(process.version)) {
    const mk = fs.mkdirSync;
    fs.mkdirSync = (p, o) => {
        if (!o || !o.recursive) return mk(p, o);
        path.resolve(p).split('/').reduce((d, x) => { const n = d + '/' + x; try { mk(n); } catch (e) { if (e.code !== 'EEXIST' && e.code !== 'EISDIR') throw e; } return n; }, '');
    };
}
