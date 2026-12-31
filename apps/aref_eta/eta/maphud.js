'use strict';
/**
 * maphud.js - Maps on cluster to the HUD while another app's cluster theme is up (Aref, Dec 1: the Rally cluster in
 * Sport covers the map; the map should go to the HUD then and come back after).
 *
 * Maps on cluster (robertn's waze-on-cluster, 0.9.0+) takes where its map shows on its render control socket:
 * {"cmd":"cluster"|"hud","on":"0"|"1"}, one JSON object a line, and answers {"ev":"status", "cluster", "hud", ...}.
 * The same switches as its own Show on row (patchd keeps them for the next start). What the map showed before the
 * theme came is kept in strip.json (cfg.mapHudPrev), so a restart in the middle still puts it back.
 *
 *   tick(themeOn)   every second: themeOn = another app's layers on the panel (strip's renderer status)
 */
const net = require('net');

const SOCK = '/dev/shm/waze-on-cluster/ctl.sock';
const ON_MS = 1200, OFF_MS = 2500, RETRY_MS = 900, HOLD_MS = 400, ASK_MS = 1500, LOOK_MS = 2500;
// a drive mode where the theme is known to show (or not): switch at once, no waiting for the renderer's status
const SIZES = { normal: 0, fit: 60, bigger: 70, big: 78, biggest: 85 };
// 'fit' (Dec 6, from Aref's photo of the HUD test grid: the HUD shows only about x 120-680, y 100-377 of its 800 x 480):
// the map 60 % wide and moved up to the top of that window, leaving its bottom right for the song and ETA card
const FIT_Y = -34;
// every size laid out the same way (Dec 9, Aref: any size but 'fit' looked wrong and lost the card): the map's top at
// the top of the visible window (y 100), or, too tall for it, centred in it; px the map moves (hud_y), by size
const HUD_Y = { fit: FIT_Y, bigger: -16, big: -2, biggest: -2 };

class MapHud {
    constructor(ctx, cfg, save, note) {
        this.ctx = ctx; this.cfg = cfg; this.save = save; this.note = note;
        this.sock = null; this.st = null; this.since = 0; this.was = null; this.nextTry = 0;
    }

    enabled() { return this.ctx.settings.get('map_hud_theme') !== false; }

    /**
     * fn(): sends (this._send) once Maps on cluster has said its status, on a connection made for it and let go HOLD_MS after. It takes
     * one owner at a time (Dec 30, Aref: its own page said "Unavailable": held from here the whole drive, it was refused every second).
     * Its page open: refused as busy, asked again every RETRY_MS by the next tick.
     */
    _with(fn) {
        if (this.sock || Date.now() < this.nextTry) return;
        this.nextTry = Date.now() + RETRY_MS;
        const s = this.connect ? this.connect() : net.createConnection(SOCK);
        let buf = '', did = false, T = setTimeout(() => s.destroy(), ASK_MS);
        this.sock = s;
        s.setEncoding('utf8');
        s.on('data', (d) => {
            buf += d;
            let i;
            while ((i = buf.indexOf('\n')) >= 0) {
                const line = buf.slice(0, i); buf = buf.slice(i + 1);
                let m = null;
                try { m = JSON.parse(line); } catch (e) { /* not ours */ }
                if (!m || m.ev !== 'status') continue;
                if (m.reason === 'busy') { if (!this.busy) { this.busy = true; this.note('map to HUD: Maps on cluster\'s page has it, trying again'); } continue; }
                this.busy = false; this.st = m;
                if (did) continue;
                did = true; clearTimeout(T); T = setTimeout(() => s.end(), HOLD_MS);
                try { fn(); } catch (e) { this.note('map to HUD: ' + e.message); }
            }
        });
        s.on('error', (e) => { if (!this.warned) { this.warned = true; this.note('map to HUD: Maps on cluster not reachable (' + (e.code || e.message) + ')'); } });
        s.on('close', () => { clearTimeout(T); if (this.sock === s) this.sock = null; });
    }

    _send(o) {
        if (!this.sock) return false;
        try { this.sock.write(JSON.stringify(o) + '\n'); return true; } catch (e) { return false; }
    }

    _where() {
        const st = this.st || {}, said = (v) => v === 0 || v === 1 || v === '0' || v === '1';
        return { cluster: said(st.cluster) ? Number(st.cluster) : 1, hud: said(st.hud) ? Number(st.hud) : 0 };
    }

    /**
     * themeOn: another app's layers on the panel (the renderer's status, ~1.5 s late). mode / modes: the drive mode now
     * and what ETA Bar learned about it (strip.json themeModes): a mode known to have the theme, or known not to, decides
     * at once (Aref, Dec 1: back to the cluster took too long after Comfort).
     */
    tick(themeOn, mode, modes) {
        const now = Date.now(), prev = this.cfg.mapHudPrev;
        const known = mode && modes && typeof modes[mode] === 'boolean' ? modes[mode] : null;
        const want = this.enabled() && (known !== null ? known : themeOn);
        if (want !== this.was) { this.was = want; this.since = known !== null ? now - Math.max(ON_MS, OFF_MS) : now; }
        // the theme up long enough: the map goes to the HUD (once; what it was is kept)
        if (want && !prev && !this.there && now - this.since >= ON_MS) this._with(() => {
            if (this.cfg.mapHudPrev) return;
            const w = this._where();
            if (w.hud === 1 && w.cluster === 0) { this.there = true; return; }            // already only on the HUD: nothing to do or undo
            // Settings > HUD map size while the theme is up: the map bigger on the HUD (the tool can't crop, so bigger
            // is the zoom); its own size is kept and put back after
            const size = this.ctx.settings.get('map_hud_size') || 'fit', pct = SIZES[size];
            const st = this.st || {}, was = st.hud_width_pct !== undefined ? Number(st.hud_width_pct) || 0 : 0;
            const wasY = st.hud_y !== undefined ? Number(st.hud_y) || 0 : 0;
            if (this._send({ cmd: 'hud', on: '1' }) && this._send({ cmd: 'cluster', on: '0' })) {
                if (pct && pct !== was) this._send({ cmd: 'hud', hud_width_pct: String(pct) });
                if (HUD_Y[size] !== undefined && wasY !== HUD_Y[size]) this._send({ cmd: 'hud', hud_y: String(HUD_Y[size]) });
                w.pct = was; w.y = wasY; w.size = size;
                this.cfg.mapHudPrev = w; this.save();
                if (this.onSent) this.onSent(true);
                this.note('map to HUD: another app\'s cluster is up (map was cluster ' + w.cluster + ', HUD ' + w.hud + ', size ' + was + ' %; now ' + (pct || was) + ' %)');
            }
        });
        if (!want) this.there = false;
        // the map on the HUD and Settings > HUD map size changed meanwhile: the new size (and place) at once
        // (Dec 6: Aref picked 'fits the HUD' while the map was up; it stayed big until the next Sport)
        if (want && prev) {
            const size = this.ctx.settings.get('map_hud_size') || 'fit';
            if (size !== prev.size) this._with(() => {
                const pct = SIZES[size];
                if (pct) this._send({ cmd: 'hud', hud_width_pct: String(pct) });
                this._send({ cmd: 'hud', hud_y: String(HUD_Y[size] !== undefined ? HUD_Y[size] : (prev.y || 0)) });
                prev.size = size; this.save();
                this.note('map on the HUD: size now ' + size + ' (' + (pct || prev.pct) + ' %)');
            });
        }
        // (Dec 31, Aref: Sport to Comfort left the cluster black for good: the cluster had no memory left for the map just then, and Maps on
        // cluster never asks again) looked at after LOOK_MS: refused, it is taken off and asked for again, by the lines below
        if (this.back && want) this.back = null;
        if (this.back && !prev && now - this.back.at >= LOOK_MS) this._with(() => {
            const b = this.back, st = this.st || {}; if (!b || this.cfg.mapHudPrev) return;
            if (st.state !== 'error' || !/memory/.test(String(st.reason)) || b.prev.cluster !== 1 || b.left <= 0) { this.back = null; return; }
            if (!this._send({ cmd: 'cluster', on: '0' })) return;
            this.note('map back: refused (' + st.reason + '), asked for again');
            this.cfg.mapHudPrev = b.prev; this.save(); this.again = b.left - 1; b.at = now;
        });
        // the theme gone (or the setting turned off): the map back to where it was
        if (prev && !want && now - this.since >= OFF_MS) this._with(() => {
            if (this.cfg.mapHudPrev !== prev) return;
            if (this.onSent) this.onSent(false);           // the HUD card leaves with the map, not after
            if (this._send({ cmd: 'cluster', on: String(prev.cluster) }) && this._send({ cmd: 'hud', on: String(prev.hud) })) {
                if (prev.pct !== undefined) this._send({ cmd: 'hud', hud_width_pct: String(prev.pct) });
                if (prev.y !== undefined) this._send({ cmd: 'hud', hud_y: String(prev.y) });
                delete this.cfg.mapHudPrev; this.save();
                this.back = { prev: prev, at: Date.now(), left: this.again === undefined ? 5 : this.again }; this.again = undefined;
                this.note('map back: cluster ' + prev.cluster + ', HUD ' + prev.hud);
            }
        });
    }
}

module.exports = { MapHud };
