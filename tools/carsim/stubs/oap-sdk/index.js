'use strict';
/**
 * Car simulator: a stand-in for BMW's oap-sdk (never shipped). It gives an app what the kit (mgu.js) asks MainApp and the
 * HMI for: a status channel, an HMI application whose components answer after a few ms, and taps, screen changes and the
 * shutdown, which the simulator's bus sends (CARSIM_BUS: { sdk: 'open' | 'close' | 'focus' | 'shutdown' }).
 */
const { EventEmitter } = require('events'), bus = require('someip')._bus;
const later = (v, ms) => new Promise((ok) => setTimeout(() => ok(v), ms === undefined ? 2 + Math.random() * 6 : ms));
class Component extends EventEmitter {
    constructor(name) { super(); this.name = name; this.setMaxListeners(0); }
}
['setProperty', 'setValue', 'setRowCount', 'setRowSelected', 'updateResources', 'setText', 'setModel', 'addRow', 'clear', 'getValue', 'getProperty'].forEach((k) => { Component.prototype[k] = () => later(); });
let handle = 1;
class Rhmi extends EventEmitter {
    constructor() { super(); this.comps = new Map(); this.updatePackage = []; }
    getByName(name) { if (!this.comps.has(name)) this.comps.set(name, new Component(name)); return this.comps.get(name); }
    show(name, on) { this.getByName(name).emit('visible', { visible: on }); }
    mapEntryState() { return later(); }
    openEntryState() { return later(null, 60).then(() => this.show('MAIN', true)); }
    openState(name) { return later(null, 60).then(() => { if (name !== 'MAIN') this.show('MAIN', false); this.show(name, true); }); }
    closeState(name) { return later(null, 30).then(() => { this.show(name, false); this.show('MAIN', true); }); }
    sendCachedUpdates() { this.updatePackage = []; return later(); }
    getResourceBundle() { return { createResourceHandles: (l) => later((Array.isArray(l) ? l : [l]).map(() => handle++)), releaseResourceHandles: () => later(), createResourceHandle: () => later(handle++), destroyResourceHandles: () => later(), getResourceHandle: () => handle++ }; }
}
class OnlineApp extends EventEmitter {
    constructor() { super(); this.rhmiApplication = null; this.startReason = 'AUTOSTART'; }
    start() {
        return later(null, 150).then(() => {
            this.rhmiApplication = new Rhmi();
            this.emit('appStatusProxyReady');
            bus.on('sdk', (m) => {
                if (m.app && m.app !== process.env.CARSIM_APP) return;
                if (m.sdk === 'open') this.emit('entryPointExecute', 'carsim', 'ENTRY_POINT', 'carsim');
                else if (m.sdk === 'close') this.rhmiApplication.show('MAIN', false);
                else if (m.sdk === 'focus') this.rhmiApplication.getByName('MAIN').emit('focus', { focus: m.on });
                else if (m.sdk === 'shutdown') this.emit('shutdown');
            });
        });
    }
    registerActive() { return later(); }
    initialized() { return later().then(() => bus.send({ up: process.env.CARSIM_APP })); }
    getLastExecutedEntryPointUuid() { return null; }
}
const quiet = {}; ['error', 'warn', 'info', 'debug', 'trace', 'fatal'].forEach((k) => { quiet[k] = () => {}; });
module.exports = { OnlineApp, logging: { getSDKLogger: () => quiet, getLogger: () => quiet } };
