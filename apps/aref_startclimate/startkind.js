'use strict';
/**
 * Which kind of start this was (Aref, Dec 11: the seats and wheel came on at every start he made himself, and never
 * at a remote start; he wants the warm-up only for a remote start).
 *
 * The car's own state says it (VehicleCondition.statusConditionVehicle, as Ambient reads it): with the engine
 * running, 3 (STANDFUNKTIONEN_KUNDE_NICHT_IM_FZG, "standing functions, customer not in the car") is a remote start;
 * 8 / 10 (drive-ready / driving) is a start made from the seat. State 3 on its own is not enough: the car is also in
 * 3 for a few minutes after it is parked and switched off (Dec 9 23:08), so it counts only with the engine running.
 * In the car logs (Dec 9-11) every one of 7 remote starts ran with nobody in the car until he got in, and the car
 * turned its own park heater on 20-30 s in (statusParkHeater STANDHEIZUNG_EIN); every start from the seat came
 * after he was in.
 *
 * When the car hasn't sent its state, the park heater coming on with the engine running is the fallback sign.
 *
 * Events, from feed(sample, now), at most one per call:
 *   { kind: 'remote', why }   the engine runs and nobody is in the car: a remote start
 *   { kind: 'ready', why }    after a remote start, the car became drive-ready (he got in); with no state from the
 *                             car, leaving P or moving instead
 *   { kind: 'manual', why }   a start made from the seat, with no remote start before it
 *   { kind: 'restart', why }  the engine back after auto start-stop, or the head unit coming up mid-drive
 *   { kind: 'unknown', why }  the engine runs, but the car sent no state and no park heater: nothing is done
 * sample = { running, stopped, inP }. condition(n): the car's state, 1-12. parkHeater(on): true only while the car says its park heater is on.
 * remembered: { remoteAt, readyAt } from before the app restarted (the head unit restarts the app on some drives).
 * Node 8.
 */
const MIN_OFF_MS = 90000;             // the engine off for less than this, then running again: auto start-stop
const WAIT_MS = 60000;                // the engine running with no state and no park heater this long: unknown
const REMOTE_MS = 20 * 60000;         // a remote start runs up to 15 min; he gets in within this of it

// BMW's state names (or wire numbers) -> 1-12, as Ambient decodes them
const CONDITIONS = { PARKEN_BN_NIO: 1, PARKEN_BN_IO: 2, STANDFUNKTIONEN_KUNDE_NICHT_IM_FZG: 3, WOHNEN: 5,
    PRUEFEN_ANALYSE_DIAGNOSE: 7, FAHRBEREITSCHAFT_HERSTELLEN: 8, FAHREN: 10, FAHRBEREITSCHAFT_BEENDEN: 12 };
const conditionOf = (x) => { const n = typeof x === 'number' ? x : CONDITIONS[x]; return n >= 1 && n <= 12 ? n : undefined; };
// either of the car's two copies; without the state, the partial networks it keeps awake (numbered the same)
const conditionFrom = (v) => {
    const n = conditionOf(v && v.statusConditionVehicle);
    if (n !== undefined) return n;
    const p = v && v.controlBasePartialNetworks;
    if (p === 0 || p === 'KEINE_KOMMUNIKATION') return 1;
    return conditionOf(typeof p === 'string' ? p.replace(/^KOM_/, '') : p);
};
const parkHeaterOn = (v) => {
    const s = v && v.statusParkHeater;
    if (s === 'STANDHEIZUNG_EIN') return true;
    if (s === 'STANDHEIZUNG_AUS') return false;
    return null;                      // SIGNAL_UNGUELTIG and the like: not known
};
const driveReady = (st) => st >= 8 && st <= 10;

class StartKind {
    constructor(remembered, opts) {
        const r = remembered || {}, o = opts || {};
        this.minOff = o.minOffMs || MIN_OFF_MS;
        this.wait = o.waitMs || WAIT_MS;
        this.window = o.remoteMs || REMOTE_MS;
        this.state = undefined;       // the car's last state
        this.heater = false;          // the car's park heater on
        this.seen = false;            // a first engine sample
        this.running = false;
        this.offAt = 0;               // the engine last stopped
        this.startAt = 0;             // the engine last started
        this.open = false;            // a start not yet told apart
        this.boot = false;            // the engine was already running when the app came up
        this.remoteAt = r.remoteAt || 0;
        this.readyAt = r.readyAt || 0;
        this.byHeater = false;        // the remote start was read from the park heater (no state)
    }
    condition(n) { if (n !== undefined) this.state = n; }
    parkHeater(on) { this.heater = on === true; }
    // a remote start he hasn't got in for yet, not long ago
    inRemote(now) { return this.remoteAt > 0 && now - this.remoteAt < this.window && this.readyAt < this.remoteAt; }
    feed(s, now) {
        const first = !this.seen;
        this.seen = true;
        if (!s.running) {
            if (this.running) this.offAt = now;
            this.running = false;
            this.open = false;
            return null;
        }
        if (!this.running) {
            this.running = true;
            this.startAt = now;
            this.boot = first;
            // auto start-stop: back within a minute and a half
            if (!first && this.offAt && now - this.offAt < this.minOff) return { kind: 'restart', why: 'engine off only ' + Math.round((now - this.offAt) / 1000) + ' s' };
            this.open = true;
        }
        const st = this.state;
        if (!this.open) {
            // after a remote start: he got in (drive-ready), once
            if (!this.inRemote(now)) return null;
            if (driveReady(st)) { this.readyAt = now; return { kind: 'ready', why: 'car state ' + st + ' after the remote start' }; }
            if (this.byHeater && st === undefined && (!s.inP || !s.stopped)) { this.readyAt = now; return { kind: 'ready', why: 'out of P after the remote start (no car state)' }; }
            return null;
        }
        // nobody in the car with the engine running: remote
        if (st !== undefined && st <= 3) {
            this.open = false; this.remoteAt = now; this.readyAt = 0; this.byHeater = false;
            return { kind: 'remote', why: 'car state ' + st + ' with the engine running' };
        }
        if (driveReady(st)) {
            this.open = false;
            // a remote start just before (the app restarted, or the engine was restarted from the seat): he's in now
            if (this.inRemote(now)) { this.readyAt = now; return { kind: 'ready', why: 'car state ' + st + ', remote start ' + Math.round((now - this.remoteAt) / 1000) + ' s before' }; }
            if (this.boot) return { kind: 'restart', why: 'app came up with the engine running, car state ' + st };
            return { kind: 'manual', why: 'car state ' + st + ' at the start' };
        }
        if (st === undefined && this.heater) {
            this.open = false; this.remoteAt = now; this.readyAt = 0; this.byHeater = true;
            return { kind: 'remote', why: 'park heater on with the engine running (no car state)' };
        }
        if (now - this.startAt > this.wait) {
            this.open = false;
            return { kind: 'unknown', why: st === undefined ? 'no car state and no park heater' : 'car state ' + st };
        }
        return null;
    }
}

module.exports = { StartKind, conditionFrom, conditionOf, parkHeaterOn, REMOTE_MS };
