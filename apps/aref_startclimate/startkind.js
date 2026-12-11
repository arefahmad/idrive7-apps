'use strict';
/**
 * Which kind of start this was (Aref, Dec 11: the seats and wheel came on at every manual start, and he wants them,
 * and the warm-up temperature, only on a remote start).
 *
 * The car tells the app no "remote start" flag we know of, so the app reads it from what it sees:
 *   - remote: the engine starts in P, stopped, with no front door opened in the DOOR_WINDOW_MS before it (nobody got
 *     in), and the engine had been off a while (not auto start-stop).
 *   - the head unit coming up with the engine already running: a remote start the head unit woke for, or a quick
 *     manual start before the head unit was up. Remote only if the car then stays in P, stopped, with no front door
 *     opened, for BOOT_WAIT_MS; a door, a gear or moving makes it manual.
 *   - manual: a front door opened just before (or at) the start.
 *   - restart: the engine coming back after auto start-stop (it was off only briefly, or the car isn't in P).
 *   - unknown: the doors haven't reported, so nobody can tell; treated as not remote.
 *
 * feed(sample, now) -> null, or { kind, why } once per start. sample = { running, stopped, inP }.
 * door(open, now): any front door open (true / false), on every report.
 * Node 8.
 */
const DOOR_WINDOW_MS = 120000;        // a front door opened this soon before the start: someone got in
const MIN_OFF_MS = 90000;             // the engine off for less than this, then running again: auto start-stop
const BOOT_WAIT_MS = 45000;           // head unit up with the engine running: this long in P with doors shut = remote

class StartKind {
    constructor(opts) {
        const o = opts || {};
        this.doorWindow = o.doorWindowMs || DOOR_WINDOW_MS;
        this.minOff = o.minOffMs || MIN_OFF_MS;
        this.bootWait = o.bootWaitMs || BOOT_WAIT_MS;
        this.seen = false;            // a first engine sample
        this.running = false;
        this.offSince = null;         // when the engine was seen stopping (null: off since before the app was up)
        this.doorKnown = false;
        this.doorOpen = false;
        this.doorAt = null;           // last time a front door was seen open
        this.boot = null;             // { at, doorAtStart }: up with the engine running, waiting to decide
    }

    door(open, now) {
        this.doorKnown = true;
        this.doorOpen = !!open;
        if (open) this.doorAt = now;
    }

    _doorSince(t) { return this.doorOpen || (this.doorAt !== null && this.doorAt >= t); }

    feed(s, now) {
        const running = !!s.running, stayed = !!s.stopped && !!s.inP;
        if (!this.seen) {
            this.seen = true;
            this.running = running;
            if (running) this.boot = { at: now };
            return null;
        }
        // up with the engine running: decide once it's clear
        if (this.boot) {
            const b = this.boot;
            if (!running) { this.boot = null; this.running = false; this.offSince = now; return { kind: 'manual', why: 'engine stopped before it was clear (up with it running)' }; }
            if (!stayed) { this.boot = null; return { kind: 'manual', why: 'up with the engine running, then out of P or moving' }; }
            // any front door seen open since the app came up: someone got in (the head unit often wakes for that door)
            if (this.doorOpen || this.doorAt !== null) { this.boot = null; return { kind: 'manual', why: 'up with the engine running, a front door opened' }; }
            if (now - b.at >= this.bootWait) {
                this.boot = null;
                if (!this.doorKnown) return { kind: 'unknown', why: 'up with the engine running, the doors never reported' };
                return { kind: 'remote', why: 'up with the engine running, ' + Math.round(this.bootWait / 1000) + ' s in P with the doors shut' };
            }
            return null;
        }
        const was = this.running;
        this.running = running;
        if (!running && was) { this.offSince = now; return null; }
        if (!running || was) return null;
        // the engine starting with the app up
        const offFor = this.offSince === null ? Infinity : now - this.offSince;
        if (!stayed) return { kind: 'restart', why: 'started out of P or moving' };
        if (offFor < this.minOff) return { kind: 'restart', why: 'off only ' + Math.round(offFor / 1000) + ' s (auto start-stop)' };
        if (!this.doorKnown) return { kind: 'unknown', why: 'the doors never reported' };
        if (this._doorSince(now - this.doorWindow)) return { kind: 'manual', why: 'a front door opened ' + (this.doorOpen ? 'and is open' : Math.round((now - this.doorAt) / 1000) + ' s before') };
        return { kind: 'remote', why: 'in P, no front door opened in the ' + Math.round(this.doorWindow / 1000) + ' s before' };
    }
}

/** DoorsWindowsRoofMirrors.CentralLockingSystemAndPanelStatus -> a front door open (true / false), or null (no value) */
const FRONT = ['statusDoorSwitchDRD', 'statusDoorSwitchPSD'];
function frontDoorOpen(v) {
    if (!v || typeof v !== 'object') return null;
    const have = FRONT.filter((k) => v[k] !== undefined);
    if (!have.length) return null;
    return have.some((k) => v[k] === 1 || /_OFFEN$/.test(String(v[k])));
}

module.exports = { StartKind, frontDoorOpen, DOOR_WINDOW_MS, MIN_OFF_MS, BOOT_WAIT_MS };
