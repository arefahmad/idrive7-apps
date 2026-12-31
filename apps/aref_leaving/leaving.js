'use strict';
/**
 * Leaving Check: the logic (main.js wires it to the car and draws the page). Read-only: it only listens.
 *
 * After a drive, when the driver's door goes open and then closed with the engine off, whatever is still open (doors,
 * windows, sunroof, hood, trunk) is posted to the homelab at once; the internet is the owner's phone hotspot, which
 * leaves with them, so a failed post is tried again every 10 s for 3 min. Once per parking. If everything is shut
 * before it went out, it is dropped.
 *
 * A value the car never sent is "unknown": it never counts as shut and never as open.
 * Node 8: no ?., ?? or object spread.
 */
const DOORS_MS = 25000;            // an open door, hood or trunk is told only if it still is this long after the driver's door shut
// The coupe's doors have no window frame: opening a front door drops its glass a little, and it goes back up after the door shuts. So as the driver's
// door shuts, its window always reads a bit open (told wrongly on Dec 29 and 30). A front window counts from more than DROP (of 50) and only if it is still
// open WINDOW_MS after the door shut.
const DROP = 4, WINDOW_MS = 8000, FRONT = /^win\.(DRD|PSD)$/;
const RETRY_MS = 10000, GIVE_UP_MS = 180000, DRIVEN_KMH = 5, ENGINE_ON_RPM = 300;

/** A door / hood / trunk value: 1 or a name ending OFFEN = open, 0 or GESCHLOSSEN = shut, anything else (2, 3, invalid) unknown. */
function openOf(x) {
    if (x === 1 || x === '1') return 'open';
    if (x === 0 || x === '0') return 'shut';
    if (typeof x === 'string') {
        if (/OFFEN$/.test(x)) return 'open';
        if (/GESCHLOSSEN$/.test(x)) return 'shut';
    }
    return 'unknown';
}
/** A window's position as a number: 0 shut, 1-50 open, 150 and up (255) no value; between: unknown. */
function windowNumber(n) {
    if (typeof n !== 'number' || !isFinite(n) || n < 0) return 'unknown';
    if (n === 0) return 'shut';
    if (n <= 50) return 'open';
    return 'unknown';
}
/** A window's status name or number: FENSTER_OFFEN / ZWISCHENSTELLUNG (2, 1) open, FENSTER_GESCHLOSSEN (0) shut, SIGNAL_UNGUELTIG (3) unknown. */
function windowEnum(x) {
    if (typeof x === 'string') {
        if (/OFFEN$|ZWISCHENSTELLUNG/.test(x)) return 'open';
        if (/GESCHLOSSEN$/.test(x)) return 'shut';
        return 'unknown';
    }
    if (x === 1 || x === 2) return 'open';
    if (x === 0) return 'shut';
    return 'unknown';
}
/** The sunroof: statusPositionSHD, SHD_NICHT_GEOEFFNET 0 shut, ZWISCHENSTELLUNG 1 and SHD_OFFEN 2 open, 3 no value / none. */
function roofOf(x) {
    if (typeof x === 'string') {
        if (/NICHT_GEOEFFNET|GESCHLOSSEN/.test(x)) return 'shut';
        if (/OFFEN$|ZWISCHENSTELLUNG/.test(x)) return 'open';
        return 'unknown';
    }
    if (x === 0) return 'shut';
    if (x === 1 || x === 2) return 'open';
    return 'unknown';
}
/** Several readings of one thing: any open = open (the safe side), else any shut = shut, else unknown. */
function combine(list) {
    if (list.indexOf('open') >= 0) return 'open';
    if (list.indexOf('shut') >= 0) return 'shut';
    return 'unknown';
}
const conditionOf = (x) => {
    const N = { PARKEN_BN_NIO: 1, PARKEN_BN_IO: 2, STANDFUNKTIONEN_KUNDE_NICHT_IM_FZG: 3, WOHNEN: 5, PRUEFEN_ANALYSE_DIAGNOSE: 7,
        FAHRBEREITSCHAFT_HERSTELLEN: 8, FAHREN: 10, FAHRBEREITSCHAFT_BEENDEN: 12 };
    const n = typeof x === 'number' ? x : N[x];
    return n >= 1 && n <= 12 ? n : undefined;
};
const SIDES = { DRD: 'driver front', PSD: 'passenger front', DRDR: 'driver rear', PSDR: 'passenger rear' };
const DOOR_KEY = /^statusDoorSwitch(DRD|PSD|DRDR|PSDR)$/;
const WINDOW_SKIP = /error|drive|movement|heat|control|available|width|request|comfort/i;

class Leaving {
    /**
     * o: { request(method, host, path, headers, body) -> Promise<{status}>, readConfig() -> {host,path,key} | null,
     *      setting(key) -> value, store: { load() -> {drove}, save({drove}) }, log, retryMs, giveUpMs }
     */
    constructor(o) {
        this.o = o || {};
        this.log = this.o.log || { info() {}, warn() {} };
        this.retryMs = this.o.retryMs || RETRY_MS;
        this.giveUpMs = this.o.giveUpMs || GIVE_UP_MS;
        this.src = {};                  // 'id|source' -> reading, id -> thing ('door.DRD', 'win.DRD', 'roof', 'hood', 'trunk')
        this.pos = {}; this.raw = {};   // id -> a window's position 0-50; its last values as sent, for the log
        this.names = {};                // id -> { group, label, name }
        this.speed = undefined; this.rpm = undefined; this.cond = undefined;
        let saved = null;
        try { saved = this.o.store && this.o.store.load(); } catch (e) { saved = null; }
        this.drove = !!(saved && saved.drove);
        this.opened = false;            // the driver's door opened with the engine off, since the last close
        this.waiting = null;            // { at }: only doors, hood or trunk open, looked at again DOORS_MS later
        this.pending = null;            // { open, at, created, lastTry, tries, flying }
        this.last = null;               // { at, open, unknown, result }
        this.addItem('door.DRD', 'doors', 'Driver', 'driver door'); this.addItem('door.PSD', 'doors', 'Passenger', 'passenger door');
        this.addItem('door.DRDR', 'doors', 'Driver rear', 'driver rear door'); this.addItem('door.PSDR', 'doors', 'Passenger rear', 'passenger rear door');
        Object.keys(SIDES).forEach((k) => this.addItem('win.' + k, 'windows', cap(SIDES[k]), SIDES[k] + ' window'));
        this.addItem('roof', 'other', 'Sunroof', 'sunroof'); this.addItem('hood', 'other', 'Hood', 'hood'); this.addItem('trunk', 'other', 'Trunk', 'trunk');
    }

    addItem(id, group, label, name) { if (!this.names[id]) this.names[id] = { group: group, label: label, name: name }; }
    on() { return this.o.setting ? this.o.setting('on') !== false : true; }
    skipRoof() { return !!(this.o.setting && this.o.setting('skipRoof')); }

    /** The car's reading of one thing: 'open', 'shut' or 'unknown' (never sent counts as unknown). */
    stateOf(id) {
        if (FRONT.test(id) && this.pos[id] <= DROP) return 'shut';          // (shut, or just the drop of an opened door)
        const vals = [], pre = id + '|';
        Object.keys(this.src).forEach((k) => { if (k.indexOf(pre) === 0) vals.push(this.src[k]); });
        return vals.length ? combine(vals) : 'unknown';
    }
    put(id, source, value) { this.src[id + '|' + source] = value; }

    /** A struct from the car (doors, windows, sunroof): every member that names something this app watches. */
    ingest(source, v, now) {
        if (!v || typeof v !== 'object') return;
        const before = this.stateOf('door.DRD');
        this.walk(source, v, 0);
        this.after(before, now === undefined ? Date.now() : now);
    }
    walk(source, v, depth) {
        Object.keys(v).forEach((k) => {
            const x = v[k];
            if (x && typeof x === 'object' && !Array.isArray(x)) { if (depth < 2) this.walk(source, x, depth + 1); return; }
            let m;
            if ((m = DOOR_KEY.exec(k))) this.put('door.' + m[1], source, openOf(x));
            else if (k === 'statusContactBonnet') this.put('hood', source, openOf(x));
            else if (k === 'statusContactBootLid' || k === 'statusContactBootLid2') this.put('trunk', source + '.' + k, openOf(x));
            else if (/^status(Position)?SHD$/.test(k)) this.put('roof', source, roofOf(x));
            else if (/window/i.test(k) && !WINDOW_SKIP.test(k)) this.window(source, k, x);
        });
    }
    window(source, k, x) {
        const m = /(DRDR|PSDR|DRD|PSD)$/.exec(k);
        let id;
        if (m) id = 'win.' + m[1];
        else {
            const base = k.replace(/^status/, '').replace(/^position/i, '');
            id = 'win.' + base;
            this.addItem(id, 'windows', humanize(base), humanize(base).toLowerCase());
        }
        const isNumber = typeof x === 'number' && !/^status/.test(k);
        if (isNumber) this.pos[id] = windowNumber(x) === 'unknown' ? undefined : x;
        if (!this.raw[id]) this.raw[id] = {};
        this.raw[id][isNumber ? 'pos' : 'status'] = x;
        this.put(id, source + '.' + k, isNumber ? windowNumber(x) : windowEnum(x));
    }

    /** From the car data once a second: { speed (km/h), rpm }. */
    feedCar(d, now) {
        if (d && typeof d.speed === 'number' && isFinite(d.speed)) this.speed = d.speed;
        if (d && typeof d.rpm === 'number' && isFinite(d.rpm)) this.rpm = d.rpm;
        if (this.speed > DRIVEN_KMH) this.driven(now);
    }
    condition(v) {
        const n = conditionOf(v && typeof v === 'object' ? v.statusConditionVehicle : v);
        if (n === undefined) return;
        this.cond = n;
        if (n === 10) this.driven(Date.now());
    }
    driven(now) {
        if (this.pending) this.log.info('leaving: driving again, the ping is dropped');
        this.pending = null; this.waiting = null;
        this.opened = false;
        if (!this.drove) { this.drove = true; this.save(); }
    }
    save() { try { if (this.o.store) this.o.store.save({ drove: this.drove }); } catch (e) { /* full disk */ } }
    /** A car time (this app's steady clock) as the time of day: the head unit's own clock can jump by hours. */
    wall(t) { return this.o.wall ? this.o.wall(t) : t; }
    engineOff() {
        if (typeof this.speed === 'number' && this.speed >= 3) return false;
        // the car says it's parked: that wins over an rpm that just stopped coming at its last value
        if (this.cond !== undefined && (this.cond <= 3 || this.cond === 12)) return true;
        return typeof this.rpm === 'number' && this.rpm < ENGINE_ON_RPM;
    }

    /** The driver's door changed: open then closed with the engine off, after a drive, is the moment to look. */
    after(before, now) {
        const door = this.stateOf('door.DRD');
        if (door === 'open' && before !== 'open') this.opened = true;       // (the engine may go off after the door opens: judged as it shuts)
        else if (door === 'shut' && before === 'open' && this.opened) {
            this.opened = false;
            if (this.drove && this.on() && this.engineOff()) this.check(now);
        }
        this.recheck();
    }
    /** What is open now: names of the things the car says are open (the unknown are not). */
    openList() {
        const out = [];
        Object.keys(this.names).forEach((id) => {
            if (id === 'door.DRD') return;
            if (id === 'roof' && this.skipRoof()) return;
            if (this.stateOf(id) === 'open') out.push(this.names[id].name);
        });
        return out;
    }
    /** Each window's last values as the car sent them, for the log. */
    windowsText() { return Object.keys(this.raw).map((id) => id.slice(4) + ' ' + this.raw[id].pos + '/' + this.raw[id].status).join(', ') || 'never sent'; }
    unknownCount() {
        let n = 0;
        Object.keys(this.names).forEach((id) => { if (this.stateOf(id) === 'unknown' && !(id === 'roof')) n++; });
        return n;
    }
    check(now) {
        const open = this.openList();
        this.log.info('leaving: the door shut; windows ' + this.windowsText() + '; open: ' + (open.join(', ') || 'nothing'));
        this.last = { at: now, open: open, unknown: this.unknownCount(), result: open.length ? 'sending' : 'nothing open' };
        this.drove = false; this.save();                        // one look per parking, whatever it finds
        if (!open.length) return;
        // a window or the sunroof stays open: told at once, while the phone's internet is still here. Doors, hood and trunk may
        // only be open while the others get out: told if they still are DOORS_MS later
        // (a front window may only be the drop of its door: whatever else is open, looked at again WINDOW_MS later, or DOORS_MS with a door or lid open too)
        const isOpen = (re) => Object.keys(this.names).some((id) => re.test(id) && id !== 'door.DRD' && !(id === 'roof' && this.skipRoof()) && this.stateOf(id) === 'open');
        const front = isOpen(FRONT), stay = isOpen(/^(win\.|roof$)/), lids = isOpen(/^(door\.|hood$|trunk$)/);
        if (stay && !front) this.ping(open, now);
        else { this.waiting = { at: now, ms: lids && !isOpen(/^(win\.(DRDR|PSDR)|roof)$/) ? DOORS_MS : WINDOW_MS }; this.last.result = 'waiting for the doors'; }
    }
    ping(open, now, at) {
        this.waiting = null;
        // (the time of day once: every try of one ping carries the same, the homelab tells a repeat by it)
        this.pending = { open: open, at: Math.round(this.wall(at === undefined ? now : at)), created: now, lastTry: -Infinity, tries: 0, flying: false };
        this.send(now);
    }
    /** Things changed before the ping went out: all shut, drop it; else send the current list. */
    recheck() {
        if (!this.pending) return;
        const open = this.openList();
        if (!open.length) { this.pending = null; if (this.last) this.last.result = 'all shut before it was sent'; return; }
        this.pending.open = open;
    }

    tick(now) {
        if (this.waiting && this.on() && now - this.waiting.at >= this.waiting.ms) {
            const open = this.openList(), at = this.waiting.at;
            this.waiting = null;
            this.log.info('leaving: looked again; windows ' + this.windowsText() + '; open: ' + (open.join(', ') || 'nothing'));
            if (open.length) this.ping(open, now, at); else if (this.last) this.last.result = 'nothing open';
        }
        const p = this.pending;
        if (!p) return Promise.resolve();
        if (!this.on()) { this.pending = null; return Promise.resolve(); }
        if (now - p.created >= this.giveUpMs) {
            this.pending = null;
            if (this.last) this.last.result = p.linked === false ? 'not linked' : 'not sent (no internet)';
            this.log.info('leaving: gave up after ' + p.tries + ' tries');
            return Promise.resolve();
        }
        if (!p.flying && now - p.lastTry >= this.retryMs) return this.send(now);
        return Promise.resolve();
    }
    send(now) {
        const p = this.pending;
        if (!p || p.flying) return Promise.resolve();
        p.lastTry = now; p.tries++;
        let cfg = null;
        try { cfg = this.o.readConfig(); } catch (e) { cfg = null; }
        if (!cfg || !cfg.host || !cfg.path || !cfg.key) { p.linked = false; if (this.last) this.last.result = 'not linked'; return Promise.resolve(); }
        p.linked = true;
        p.flying = true;
        const body = JSON.stringify({ type: 'leaving', open: p.open, at: p.at });
        let req;
        try { req = this.o.request('POST', cfg.host, cfg.path, { 'Content-Type': 'application/json', 'X-Car-Key': cfg.key }, body); } catch (e) { req = Promise.reject(e); }
        return Promise.resolve(req)
            .then((r) => {
                p.flying = false;
                if (r && r.status >= 200 && r.status < 300) {
                    if (this.pending === p) this.pending = null;
                    if (this.last) this.last.result = 'sent';
                    this.log.info('leaving: sent (' + p.open.length + ' open)');
                } else if (this.last) this.last.result = 'sending (answer ' + (r && r.status) + ')';
            }, (e) => { p.flying = false; if (this.last) this.last.result = 'sending (no internet)'; });
    }

    /** For the page. */
    snapshot() {
        const rows = Object.keys(this.names).map((id) => ({ id: id, group: this.names[id].group, label: this.names[id].label, state: this.stateOf(id) }));
        let linked = false;
        try { linked = !!(this.o.readConfig && this.o.readConfig()); } catch (e) { linked = false; }
        return { rows: rows, last: this.last ? Object.assign({}, this.last, { at: this.wall(this.last.at) }) : this.last, linked: linked, on: this.on(), skipRoof: this.skipRoof(), pending: !!this.pending };
    }
}

function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
function humanize(s) { return cap(String(s).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase()); }

module.exports = { Leaving, openOf, windowNumber, windowEnum, roofOf, combine, conditionOf, RETRY_MS, GIVE_UP_MS, DOORS_MS, WINDOW_MS, DROP };
