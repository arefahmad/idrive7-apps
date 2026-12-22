'use strict';
/**
 * Car simulator: a stand-in for BMW's someip binding (never shipped). The vehicle and the iPhone are the simulator's bus
 * (CARSIM_BUS, a unix socket, one JSON line a message: { i: interface, n: instance, f: field, v: value }). A field's
 * last value is kept, as a provider's getter gives it. An interface the bus never offered stays unavailable.
 */
const net = require('net'), { EventEmitter } = require('events');
const bus = new EventEmitter(); bus.setMaxListeners(0);
const last = new Map(), offered = new Set();
let sock = null, wait = [];
bus.send = (o) => { const s = JSON.stringify(o) + '\n'; if (sock) sock.write(s); else wait.push(s); };
if (process.env.CARSIM_BUS) {
    let left = '';
    sock = net.connect(process.env.CARSIM_BUS); sock.setEncoding('utf8');
    sock.on('data', (d) => {
        const L = (left + d).split('\n'); left = L.pop();
        L.forEach((s) => {
            let m; try { m = JSON.parse(s); } catch (e) { return; }
            if (m.sdk) { bus.emit('sdk', m); return; }
            const k = m.i + '/' + m.n;
            if (!offered.has(k)) { offered.add(k); bus.emit('offer', k); }
            if (m.f) { last.set(k + '.' + m.f, m.v); bus.emit(k + '.' + m.f, m.v); }
        });
    });
    sock.on('error', () => {}); sock.on('close', () => process.exit(0));
    bus.send({ hello: process.env.CARSIM_APP });
}
function buildProxy(cfg, instance) {
    const k = cfg.name + '/' + instance, subs = [];
    const on = (ev, fn) => { bus.on(ev, fn); subs.push([ev, fn]); };
    return Promise.resolve({
        init: () => Promise.resolve(),
        isAvailable: () => offered.has(k),
        subscribeToAvailability: (fn) => { on('offer', (x) => { if (x === k) fn(true); }); if (offered.has(k)) setImmediate(() => fn(true)); },
        subscribe: (o) => { on(k + '.' + o.name, (v) => o.onReceive(v)); if (last.has(k + '.' + o.name)) setImmediate(() => o.onReceive(last.get(k + '.' + o.name))); return Promise.resolve(); },
        getValue: (f) => (last.has(k + '.' + f) ? Promise.resolve(last.get(k + '.' + f)) : Promise.reject(new Error('no value'))),
        setValue: (f, v) => { bus.send({ set: k + '.' + f, v: v }); return Promise.resolve(); },
        callMethod: (m, p) => { bus.send({ call: k + '.' + m, v: p }); return Promise.reject(new Error('carsim: no ' + m)); },
        shutdown: () => { subs.forEach((s) => bus.removeListener(s[0], s[1])); return Promise.resolve(); },
    });
}
module.exports = { buildProxy, _bus: bus };
