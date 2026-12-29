'use strict';
/**
 * Touchpad (Car Hub, Dec 2026): a test whether CarPlay takes touches from BMW's own media interface
 * (MediaPlayer.sendTouchEvent on CarPlayMedia), so that a swipe on top of the iDrive knob could scroll it (Aref's idea,
 * from a video of an older BMW). Parked only, started by hand, over by itself. Nothing of CarPlay is changed.
 *
 *   idle -> wait (time to open a long list in CarPlay) -> up -> down (two made-up swipes) -> live (the knob's touchpad
 *   as a finger on the screen) -> done
 *
 * Every touch that goes down comes up again: at the end, when the car leaves P, when the pad goes quiet, on an error.
 */
const WAIT_MS = 15000, DOWN_AT = 20000, LIVE_AT = 25000, END_AT = 145000;
const HOME = { x: 800, y: 300 }, BOX = { x0: 40, x1: 1240, y0: 30, y1: 450 };      // inside the screen whether CarPlay counts 1280 or 1920 across
const NONE = 4000, GAIN = 0.9, SLACK = 14, QUIET_MS = 400, GAP_MS = 25;

/** One finger on CarPlay's screen: send(x, y, action) -> Promise(answer). One call at a time, the newest place wins, the lift is never lost. */
class Finger {
    constructor(send, note) { this.send = send; this.note = note; this.is = false; this.want = null; this.busy = false; this.sent = 0; this.answers = {}; }
    _queue(p) { this.want = p; this._go(); }
    move(x, y) { this.is = true; this._queue({ x: Math.round(Math.max(BOX.x0, Math.min(BOX.x1, x))), y: Math.round(Math.max(BOX.y0, Math.min(BOX.y1, y))), a: 'TOUCH' }); }
    lift() { if (!this.is) return; this.is = false; const p = this.want || this.at; this._queue(Object.assign({}, p, { a: 'UNTOUCH' })); }
    _go() {
        if (this.busy || !this.want) return;
        const p = this.want; this.want = null; this.busy = true; this.at = p; this.sent++;
        const next = (r) => {
            const k = p.a + ' ' + r; if (!this.answers[k]) this.note('CarPlay answers ' + k);
            this.answers[k] = (this.answers[k] || 0) + 1;
            setTimeout(() => { this.busy = false; this._go(); }, GAP_MS);
        };
        Promise.resolve().then(() => this.send(p.x, p.y, p.a)).then((r) => next(JSON.stringify(r)), (e) => next('failed: ' + (e && e.message || e)));
    }
}

class Test {
    /** o: { send(x, y, action), parked() -> bool, note(line), changed(stage), now() } */
    constructor(o) {
        this.o = o; this.now = o.now || Date.now; this.stage = 'idle'; this.t0 = 0; this.f = new Finger(o.send, o.note);
        this.frames = 0; this.range = null; this.pad = null; this.swipes = 0; this.why = '';
    }
    running() { return this.stage !== 'idle' && this.stage !== 'done'; }
    start() {
        if (this.running()) return false;
        if (!this.o.parked()) { this.why = 'Put the car in P first'; return false; }
        this.f = new Finger(this.o.send, this.o.note); this.frames = this.swipes = 0; this.range = this.pad = null; this.why = '';
        this.t0 = this.now(); this._to('wait'); return true;
    }
    stop(why) {
        if (!this.running()) return;
        this.f.lift(); this.pad = null; this.why = why || '';
        this.o.note('test over' + (why ? ' (' + why + ')' : '') + ': ' + this.f.sent + ' touches sent, ' + JSON.stringify(this.f.answers) + '; touchpad ' + this.frames + ' frames, ' + this.swipes + ' swipes, range ' + JSON.stringify(this.range));
        this._to('done');
    }
    _to(s) { this.stage = s; this.o.note('stage ' + s); if (this.o.changed) this.o.changed(s); }
    /** 40 times a second while it runs. */
    tick() {
        if (!this.running()) return;
        const now = this.now(), t = now - this.t0;
        if (!this.o.parked()) { this.stop('the car left P'); return; }
        if (t >= END_AT) { this.stop(''); return; }
        if (this.stage === 'wait' && t >= WAIT_MS) this._to('up');
        else if (this.stage === 'up' && t >= DOWN_AT) { this.f.lift(); this._to('down'); }
        else if (this.stage === 'down' && t >= LIVE_AT) { this.f.lift(); this._to('live'); }
        if (this.stage === 'up' || this.stage === 'down') {
            // a made-up swipe: 230 px over 0.5 s, held a moment, up
            const u = (t - (this.stage === 'up' ? WAIT_MS : DOWN_AT)) / 500, d = this.stage === 'up' ? -1 : 1;
            if (u <= 1) this.f.move(HOME.x, HOME.y + d * (Math.max(0, u) * 230 - 115)); else if (u > 1.1) this.f.lift();
        }
        if (this.stage === 'live' && this.pad && now - this.pad.at > QUIET_MS) { this.pad = null; this.f.lift(); }
    }
    /** The knob's touchpad (ControllerElements ZBETouchFrontSide): one finger's place, or none. */
    frame(v) {
        if (!this.running() || !v) return;
        const x = v.touchCoordinatesX1FrontSide, y = v.touchCoordinatesY1FrontSide;
        if (typeof x !== 'number' || typeof y !== 'number') return;
        this.frames++;
        if (this.frames <= 6) this.o.note('touchpad ' + JSON.stringify(v));
        const on = x < NONE && y < NONE, now = this.now();
        if (on) { const r = this.range = this.range || [x, x, y, y]; r[0] = Math.min(r[0], x); r[1] = Math.max(r[1], x); r[2] = Math.min(r[2], y); r[3] = Math.max(r[3], y); }
        if (this.stage !== 'live') return;
        if (!on) { if (this.pad) { this.pad = null; this.f.lift(); } return; }
        if (!this.pad) { this.pad = { x: x, y: y, at: now, moved: false }; return; }
        const p = this.pad; p.at = now;
        // resting on the knob is no touch: only a finger that moves goes down
        if (!p.moved && Math.abs(x - p.x) < SLACK && Math.abs(y - p.y) < SLACK) return;
        if (!p.moved) { p.moved = true; this.swipes++; }
        this.f.move(HOME.x + (x - p.x) * GAIN, HOME.y + (y - p.y) * GAIN);
    }
    left() { return Math.max(0, Math.ceil((this.stage === 'wait' ? WAIT_MS : END_AT) / 1000 - (this.now() - this.t0) / 1000)); }
}

module.exports = { Test, Finger, HOME, BOX, WAIT_MS, DOWN_AT, LIVE_AT, END_AT };
