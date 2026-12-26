'use strict';
/**
 * Drive Replay: the logic (main.js wires it to the car and draws the page).
 *
 * Records a drive (position, speed, g) in memory, one sample a second while moving and one every 5 s when stopped,
 * keeps a safety copy once a minute (written asynchronously), and after parking posts it to the owner's homelab in
 * parts of at most 1500 points. Drives that could not be sent are kept (20 newest) and sent later when online.
 *
 * A drive starts over 5 km/h and ends after 3 min standing with the engine off, or at shutdown. 4 hours at most.
 * Location is private: coordinates are never logged and nothing is posted anywhere but the config's host.
 * Node 8: no ?., ?? or object spread; no recursive mkdir.
 */
const fs = require('fs');
const path = require('path');

const START_KMH = 5, STAND_KMH = 1, END_STAND_MS = 180000, MAX_MS = 4 * 3600000, SAFE_MS = 60000, MAX_UNSENT = 20, PART = 1500;
const MOVING_MS = 1000, STOPPED_MS = 5000, POS_FRESH_MS = 15000, RETRY_MS = 30000, ENGINE_ON_RPM = 300;
const ACTIVE = 'replay_active.json', PREFIX = 'replay_drive_';

/** A position from the car (CurrentLocation extends Wgs84Coordinate3D: latitude, longitude, coordinatesValid) -> { lat, lon } or null. */
function coords(v, depth) {
    if (!v || typeof v !== 'object' || (depth || 0) > 4) return null;
    if (typeof v.latitude === 'number' || typeof v.longitude === 'number') {
        if (v.coordinatesValid === false || v.coordinatesValid === 0) return null;
        let lat = v.latitude, lon = v.longitude;
        if (typeof lat !== 'number' || typeof lon !== 'number' || !isFinite(lat) || !isFinite(lon)) return null;
        // degrees (the catalog says Double); whole numbers of millions are 1e-7 degrees
        if (Number.isInteger(lat) && Number.isInteger(lon) && Math.max(Math.abs(lat), Math.abs(lon)) > 1e6) { lat *= 1e-7; lon *= 1e-7; }
        if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
        if (lat === 0 && lon === 0) return null;
        return { lat: lat, lon: lon };
    }
    const keys = Object.keys(v);
    for (let i = 0; i < keys.length; i++) {
        const x = v[keys[i]];
        if (x && typeof x === 'object') { const c = coords(x, (depth || 0) + 1); if (c) return c; }
    }
    return null;
}
const r1 = (x) => Math.round(x * 10) / 10, r2 = (x) => Math.round(x * 100) / 100, r6 = (x) => Math.round(x * 1e6) / 1e6;
const num = (x) => (typeof x === 'number' && isFinite(x) ? x : null);
function haversine(a, b) {
    const R = 6371000, rad = Math.PI / 180, dLat = (b[1] - a[1]) * rad, dLon = (b[2] - a[2]) * rad;
    const h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** { n, km, top } of a points list [[t, lat, lon, kmh, gLat, gLong]...]. */
function summarize(points) {
    let m = 0, top = 0;
    for (let i = 0; i < points.length; i++) {
        if (typeof points[i][3] === 'number' && points[i][3] > top) top = points[i][3];
        if (i) { const d = haversine(points[i - 1], points[i]), dt = points[i][0] - points[i - 1][0]; if (dt <= 0 || d / dt < 100) m += d; }   // (a jump of over 360 km/h is a GPS glitch)
    }
    return { n: points.length, km: Math.round(m / 10) / 100, top: r1(top) };
}

class Replay {
    /**
     * o: { dataDir, request(method, host, path, headers, body) -> Promise<{status}>, readConfig() -> {host,path,key} | null,
     *      online() -> bool (optional), setting(key), log }
     */
    constructor(o) {
        this.o = o;
        this.log = o.log || { info() {}, warn() {} };
        this.dir = o.dataDir;
        this.pos = null; this.speed = undefined; this.rpm = undefined; this.gLat = null; this.gLong = null;
        this.drive = null;                 // { start, points, lastSample, standSince, lastSafe, safeN, safing }
        this.unsent = [];                  // { id, start, end, n, km, top, parts: sent parts }, oldest first
        this.last = null;                  // { id, start, end, n, km, top, sent }
        this.sending = false; this.nextTry = 0; this.linked = null;
        this.ready = false;
    }
    recording() { return this.o.setting ? this.o.setting('record') !== false : true; }
    file(id) { return path.join(this.dir, PREFIX + id + '.json'); }

    /** At start: drives left from before (a finished drive's file, or the safety copy of one cut off) are found again. */
    init() {
        return new Promise((resolve) => {
            fs.readdir(this.dir, (e, names) => {
                if (e) { this.ready = true; resolve(); return; }
                const ids = names.filter((n) => n.indexOf(PREFIX) === 0 && /\.json$/.test(n)).map((n) => n.slice(PREFIX.length, -5));
                const queue = ids.slice();
                const next = () => {
                    const id = queue.shift();
                    if (!id) { this.recoverActive(resolve); return; }
                    fs.readFile(this.file(id), 'utf8', (er, txt) => {
                        try {
                            const d = JSON.parse(txt);
                            if (!er && d && d.points && d.points.length) this.unsent.push({ id: d.id, start: d.start, end: d.end, n: d.points.length, km: summarize(d.points).km, top: summarize(d.points).top, parts: 0 });
                        } catch (x) { /* a broken file: left alone */ }
                        setImmediate(next);
                    });
                };
                next();
            });
        });
    }
    recoverActive(done) {
        const f = path.join(this.dir, ACTIVE);
        fs.readFile(f, 'utf8', (e, txt) => {
            const fin = () => { this.unsent.sort((a, b) => a.start - b.start); this.prune(); this.last = this.last || null; this.ready = true; done(); };
            if (e) { fin(); return; }
            let d = null;
            try { d = JSON.parse(txt); } catch (x) { d = null; }
            if (!d || !d.points || d.points.length < 2) { fs.unlink(f, () => fin()); return; }
            const end = d.start + d.points[d.points.length - 1][0] * 1000;
            this.store({ id: d.id, start: d.start, end: end, points: d.points }, false, (kept) => { if (kept) fs.unlink(f, () => fin()); else fin(); });
        });
    }

    position(v, now) {
        const c = coords(v);
        if (c) this.pos = { lat: c.lat, lon: c.lon, at: now === undefined ? Date.now() : now };
    }
    /** { speed (km/h), rpm, gLat, gLong } as the kit has them. */
    feedCar(d) {
        if (!d) return;
        if (num(d.speed) !== null) this.speed = d.speed;
        if (num(d.rpm) !== null) this.rpm = d.rpm;
        this.gLat = num(d.gLat); this.gLong = num(d.gLong);
    }
    engineOff() { return typeof this.rpm === 'number' ? this.rpm < ENGINE_ON_RPM : true; }

    /** Once a second. Returns a promise when it started something asynchronous (a send, a write). */
    tick(now) {
        const work = [];
        const moving = typeof this.speed === 'number' && this.speed >= STAND_KMH;
        if (!this.drive) {
            if (this.recording() && typeof this.speed === 'number' && this.speed > START_KMH) { this.drive = { start: now, points: [], lastSample: -Infinity, standSince: null, lastSafe: now, safeN: 0 }; this.log.info('replay: drive started'); }
        } else if (!this.recording()) {
            work.push(this.end(now, false));
        }
        const d = this.drive;
        if (d) {
            if (moving) d.standSince = null; else if (d.standSince === null) d.standSince = now;
            const every = moving ? MOVING_MS : STOPPED_MS;
            if (now - d.lastSample >= every && this.pos && now - this.pos.at <= POS_FRESH_MS) {
                d.lastSample = now;
                d.points.push([Math.round((now - d.start) / 1000), r6(this.pos.lat), r6(this.pos.lon), r1(typeof this.speed === 'number' ? this.speed : 0),
                    this.gLat === null ? 0 : r2(this.gLat), this.gLong === null ? 0 : r2(this.gLong)]);
            }
            if (now - d.start >= MAX_MS || (d.standSince !== null && now - d.standSince >= END_STAND_MS && this.engineOff())) work.push(this.end(now, false));
            else if (now - d.lastSafe >= SAFE_MS) work.push(this.safety(now));
        } else {
            work.push(this.flush(now));
        }
        return Promise.all(work);
    }

    /** The safety copy, once a minute, written in the background (nothing synchronous while driving). */
    safety(now) {
        const d = this.drive;
        d.lastSafe = now;
        if (d.points.length === d.safeN || d.points.length < 2) return Promise.resolve();
        d.safeN = d.points.length;
        const body = JSON.stringify({ id: this.idOf(d.start), start: this.wall(d.start), points: d.points });
        const f = path.join(this.dir, ACTIVE);
        return new Promise((ok) => fs.writeFile(f + '.tmp', body, (e) => (e ? ok() : fs.rename(f + '.tmp', f, () => ok()))));
    }
    /** A car time (this app's steady clock) as the time of day: the head unit's own clock can jump by hours. */
    wall(t) { return Math.round(this.o.wall ? this.o.wall(t) : t); }
    idOf(start) { return 'd' + start.toString(36); }

    /** The drive is over (standing, the cap, recording turned off, or the shutdown: sync). */
    end(now, sync) {
        const d = this.drive;
        this.drive = null;
        if (!d) return Promise.resolve();
        const f = path.join(this.dir, ACTIVE);
        const finish = () => { try { if (sync) fs.unlinkSync(f); else fs.unlink(f, () => {}); } catch (e) { /* none */ } };
        if (d.points.length < 2) { finish(); return Promise.resolve(); }
        const start = this.wall(d.start), end = start + d.points[d.points.length - 1][0] * 1000;
        this.log.info('replay: drive ended, ' + d.points.length + ' points');
        const drive = { id: this.idOf(d.start), start: start, end: end, points: d.points };
        // (the safety copy goes only once the drive itself is kept)
        if (sync) { if (this.storeSync(drive)) finish(); return Promise.resolve(); }
        return new Promise((ok) => this.store(drive, true, (kept) => { if (kept) finish(); ok(); }));
    }
    entry(drive, s) { return { id: drive.id, start: drive.start, end: drive.end, n: s.n, km: s.km, top: s.top, parts: 0 }; }
    store(drive, add, done) {
        const s = summarize(drive.points), e = this.entry(drive, s);
        fs.writeFile(this.file(drive.id) + '.tmp', JSON.stringify(drive), (err) => {
            const fin = () => { this.unsent.push(e); if (add) { this.unsent.sort((a, b) => a.start - b.start); this.prune(); } this.last = { id: e.id, start: e.start, end: e.end, n: e.n, km: e.km, top: e.top, sent: false }; done(true); };
            if (err) { this.log.warn('replay: could not keep a drive: ' + err.code); fs.unlink(this.file(drive.id) + '.tmp', () => done(false)); return; }
            fs.rename(this.file(drive.id) + '.tmp', this.file(drive.id), (e2) => { if (e2) { this.log.warn('replay: could not keep a drive: ' + e2.code); done(false); } else fin(); });
        });
    }
    storeSync(drive) {
        const s = summarize(drive.points), e = this.entry(drive, s);
        try {
            fs.writeFileSync(this.file(drive.id), JSON.stringify(drive));
            this.unsent.push(e); this.unsent.sort((a, b) => a.start - b.start); this.prune();
            this.last = { id: e.id, start: e.start, end: e.end, n: e.n, km: e.km, top: e.top, sent: false };
            return true;
        } catch (err) { this.log.warn('replay: could not keep a drive: ' + err.code); return false; }
    }
    prune() {
        while (this.unsent.length > MAX_UNSENT) { const old = this.unsent.shift(); fs.unlink(this.file(old.id), () => {}); }
    }
    /** The shutdown: the drive in progress is kept now. */
    shutdown(now) { if (this.drive) this.end(now === undefined ? Date.now() : now, true); }

    /** "Delete unsent drives". */
    deleteUnsent() {
        const list = this.unsent;
        this.unsent = [];
        list.forEach((e) => fs.unlink(this.file(e.id), () => {}));
        if (this.last && !this.last.sent) this.last = null;
        return list.length;
    }

    /** After parking, with the internet: oldest first, in parts; a failed part is tried again in 30 s. */
    flush(now) {
        if (this.sending || this.drive || !this.unsent.length || now < this.nextTry) return Promise.resolve();
        let cfg = null;
        try { cfg = this.o.readConfig(); } catch (e) { cfg = null; }
        this.linked = !!(cfg && cfg.host && cfg.path && cfg.key);
        if (!this.linked) return Promise.resolve();
        if (this.o.online && !this.o.online()) return Promise.resolve();
        this.sending = true;
        return this.sendAll(cfg, now).then(() => { this.sending = false; }, () => { this.sending = false; this.nextTry = now + RETRY_MS; });
    }
    sendAll(cfg, now) {
        const e = this.unsent[0];
        if (!e) return Promise.resolve();
        return new Promise((ok, no) => fs.readFile(this.file(e.id), 'utf8', (er, txt) => {
            let d = null;
            try { d = JSON.parse(txt); } catch (x) { d = null; }
            if (er || !d || !d.points) { this.unsent.shift(); ok(); return; }        // gone or broken: not worth keeping
            const parts = Math.max(1, Math.ceil(d.points.length / PART));
            const step = (p) => {
                if (p > parts) return Promise.resolve(true);
                const body = JSON.stringify({ type: 'drive', id: d.id, start: d.start, end: d.end, part: p, parts: parts, points: d.points.slice((p - 1) * PART, p * PART) });
                return Promise.resolve().then(() => this.o.request('POST', cfg.host, cfg.path, { 'Content-Type': 'application/json', 'X-Car-Key': cfg.key }, body))
                    .then((r) => { if (r && r.status >= 200 && r.status < 300) { e.parts = p; return step(p + 1); } if (r && r.status === 400) { this.log.warn('replay: a drive was refused as not valid: kept here, the next ones go on'); return 'refused'; } this.nextTry = now + RETRY_MS; return false; },
                        () => { this.nextTry = now + RETRY_MS; return false; });
            };
            step((e.parts || 0) + 1).then((done) => {
                if (done) {
                    const i = this.unsent.indexOf(e);
                    if (i >= 0) this.unsent.splice(i, 1);
                    if (done === 'refused') { ok(this.unsent.length ? this.sendAll(cfg, now) : undefined); return; }
                    fs.unlink(this.file(e.id), () => {});
                    if (this.last && this.last.id === e.id) this.last.sent = true;
                    else if (!this.last) this.last = { id: e.id, start: e.start, end: e.end, n: e.n, km: e.km, top: e.top, sent: true };
                    this.log.info('replay: sent a drive (' + parts + ' parts)');
                    ok(this.unsent.length ? this.sendAll(cfg, now) : undefined);
                } else ok();
            }, no);
        }));
    }

    snapshot() {
        const d = this.drive;
        let linked = this.linked;
        try { linked = !!(this.o.readConfig && this.o.readConfig()); } catch (e) { linked = false; }
        return { recording: this.recording(), driving: !!d, points: d ? d.points.length : 0, last: this.last, waiting: this.unsent.length, linked: linked };
    }
}

module.exports = { Replay, coords, summarize, haversine, PART, MAX_UNSENT };
