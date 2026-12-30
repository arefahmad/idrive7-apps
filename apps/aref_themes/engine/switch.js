'use strict';
/**
 * switch.js - the theme's side of the switch between Comfort and Sport (Dec 30, Aref: the switch "is horrible all around";
 * the logs: dark gaps, the theme drawn piece by piece, BMW's default cluster in between, the map late). One motion each way:
 *
 *   Comfort -> Sport   the theme makes ALL its layers hidden (opacity 0, written to the cluster), waits until every one is
 *                      shown (written), then the cluster itself fades them in together: ~350 ms, one `animate` per layer.
 *                      ETA Bar leaves its layers up until the fade is over, behind the theme.
 *   Sport -> Comfort   the theme stays up; ETA Bar (told through the link) puts its layers and the map back behind it;
 *                      when ETA Bar says ready (or ETA_MAX_MS passed, or it is not there) the cluster fades the whole theme
 *                      out in one motion, and only then are the layers dropped.
 *
 * Nothing here draws. The hooks do (hud.js): build(), complete(), animate(from, to, ms), settle(level), drop(). tick() is
 * called every TICK_MS by the owner; every time here comes from now(), so a test runs it on a made-up clock.
 *
 * state: off | preparing | fadein | on | leaving | fadeout (handover_link.js says what each means to ETA Bar)
 */
const FADE_MS = 350, SETTLE_MS = 60;           // the fade, and how long after its end the animations are stopped and the end set outright
const PREP_MIN_MS = 80, PREP_MAX_MS = 2500;    // preparing: shortest, and the longest before it fades in whatever is written by then
const ETA_MAX_MS = 1400;                       // leaving: the longest to wait for ETA Bar
const EASE = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };

class Switch {
    /** o: { link, hooks, now, log, fadeMs } */
    constructor(o) {
        this.link = o.link; this.hooks = o.hooks; this.now = o.now || Date.now; this.log = o.log || (() => {});
        this.fadeMs = o.fadeMs || FADE_MS;
        this.state = 'off'; this.since = 0; this.gen = 0;
        this.fadeAt = 0; this.fadeFrom = 0; this.fadeTo = 0; this.ms = 0;
    }

    /** A layout's layers are up (or being made) and this decides when they are seen. */
    holds() { return this.state !== 'off'; }

    /** How visible the theme is now, 0-1, as the cluster plays it. */
    level() {
        const s = this.state;
        if (s === 'fadein' || s === 'fadeout') return this.fadeFrom + (this.fadeTo - this.fadeFrom) * EASE((this.now() - this.fadeAt) / this.ms);
        return s === 'on' || s === 'leaving' ? 1 : 0;
    }

    _set(state, extra) {
        if (state !== this.state) this.log('switch: ' + this.state + ' -> ' + state + (extra ? ' (' + extra + ')' : ''));
        this.state = state; this.since = this.now();
        this.link.write({ state: state, gen: this.gen, fadeAt: this.fadeAt, fadeMs: this.ms });
    }

    /** The layout's layers are made (hidden: the owner built them with level 0): wait for them to be written. */
    entered() {
        if (this.state !== 'off') return;
        this._set('preparing');
    }

    /** The mode says the theme should be seen (on) or not. */
    want(on) {
        const s = this.state;
        if (on) {
            if (s === 'leaving') this._set('on', 'back before ETA Bar was ready');
            else if (s === 'fadeout') this._fade('fadein', 1, 'back during the fade out');
        } else {
            if (s === 'preparing') { this._set('off', 'gone before it was seen'); this.hooks.drop(); }
            else if (s === 'fadein') this._fade('fadeout', 0, 'gone during the fade in');
            else if (s === 'on') { this.gen++; this._set('leaving'); this.tick(); }
        }
    }

    /** The owner rebuilt the layers at once (a setting changed, another theme): they are seen as they are. */
    reset(seen) {
        this.state = seen ? 'on' : 'off'; this.since = this.now();
        this.link.write({ state: this.state, gen: this.gen });
    }

    _fade(state, to, why) {
        const from = this.level(), t = this.now();
        // (reversed from where it is: the same animation number on each layer, so the renderer carries on from there, no jump)
        const ms = Math.max(120, Math.round(this.fadeMs * Math.abs(to - from)));
        this.fadeFrom = from; this.fadeTo = to; this.fadeAt = t; this.ms = ms;
        this.hooks.animate(from, to, ms);
        this._set(state, why);
    }

    tick() {
        const t = this.now(), s = this.state;
        this.link.beat();
        if (s === 'preparing') {
            const waited = t - this.since;
            if ((waited >= PREP_MIN_MS && this.hooks.complete()) || waited >= PREP_MAX_MS) {
                this._fade('fadein', 1, waited >= PREP_MAX_MS && !this.hooks.complete() ? 'not all written after ' + waited + ' ms' : 'written in ' + waited + ' ms');
            }
        } else if (s === 'fadein' || s === 'fadeout') {
            if (t >= this.fadeAt + this.ms + SETTLE_MS) {
                if (s === 'fadein') { this.hooks.settle(1); this._set('on'); }
                else { this._set('off'); this.hooks.drop(); }       // (off first: the drop rebuilds, and may make a theme again at once)
            }
        } else if (s === 'leaving') {
            const p = this.link.partner(), ready = p && p.state === 'ready' && p.for === this.gen;
            if (ready || !p || t - this.since >= ETA_MAX_MS) this._fade('fadeout', 0, ready ? 'ETA Bar ready after ' + (t - this.since) + ' ms' : p ? 'ETA Bar not ready after ' + (t - this.since) + ' ms' : 'no ETA Bar');
        }
    }
}

module.exports = { Switch, FADE_MS, SETTLE_MS, PREP_MIN_MS, PREP_MAX_MS, ETA_MAX_MS, EASE };
