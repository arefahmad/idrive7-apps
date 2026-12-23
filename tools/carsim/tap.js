#!/usr/bin/env node
'use strict';
/**
 * Car simulator: between an app and the centre renderer, every message kept with its time (its own process, so nothing waits
 * for it).  tap.js <listen socket> <renderer socket> <out file>     the file: records of f64 ms, u32 connection, u32 length, bytes
 * Read back by centre_at() in judge.js: any moment of the run drawn again exactly.
 */
const net = require('net'), fs = require('fs');
const [, , L, R, OUT] = process.argv, fd = fs.openSync(OUT, 'w'); let conns = 0, queue = [], busy = false;
const pump = () => { if (busy || !queue.length) return; busy = true; const b = Buffer.concat(queue); queue = []; fs.write(fd, b, 0, b.length, null, () => { busy = false; pump(); }); };
net.createServer((a) => {
    const id = ++conns, b = net.connect(R);
    a.on('data', (d) => { b.write(d); const h = Buffer.alloc(16); h.writeDoubleLE(Date.now(), 0); h.writeUInt32LE(id, 8); h.writeUInt32LE(d.length, 12); queue.push(h, d); pump(); });
    b.on('data', (d) => a.write(d));
    const end = () => { a.destroy(); b.destroy(); }; [a, b].forEach((s) => { s.on('error', end); s.on('close', end); });
}).listen(L);
