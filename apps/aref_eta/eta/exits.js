'use strict';
/**
 * exits.js - the number of the motorway exit a turn takes (Aref, Jan 1: the old card said it). The phone sends the car only "WIS-190 East, Capitol Dr" (its own
 * card page had the number, drawn by the phone), so it is looked up here: the exits of the US with their signs, from OpenStreetMap ((c) OpenStreetMap
 * contributors, ODbL; tools/make_exits.py), in the app's own data. The car's position is used on the car only; nothing is asked of the internet.
 *   find(pos { lat, lon }, metres to the turn, its words) -> "76A" or null: only when the sign's words match and one exit fits the distance
 */
const fs = require('fs'), path = require('path');
const DIR = { north: 'N', south: 'S', east: 'E', west: 'W', n: 'N', s: 'S', e: 'E', w: 'W', northbound: 'N', southbound: 'S', eastbound: 'E', westbound: 'W' };
const SHORT = { drive: 'dr', street: 'st', avenue: 'ave', av: 'ave', road: 'rd', boulevard: 'blvd', highway: 'hwy', parkway: 'pkwy', lane: 'ln', court: 'ct', place: 'pl', terrace: 'ter', trail: 'trl', circle: 'cir', expressway: 'expy', freeway: 'fwy', turnpike: 'tpke',
    north: 'n', south: 's', east: 'e', west: 'w', saint: 'st', mount: 'mt', fort: 'ft' };
/** "WIS-190 East", "WI 190 East", "I 94 East" -> { route: 'S190', dir: 'E' }; else { name: 'capitol dr' } */
function word(s) {
    s = String(s || '').trim();
    const m = /^([A-Za-z]+(?:[ -](?:Hwy|Highway|Route|Rte|Rt))?\.?)[ -]?(\d{1,4}[A-Z]?)(?:\s+(.*))?$/.exec(s);
    if (m && !/^(exit|mile)$/i.test(m[1])) {
        const t = m[1].toUpperCase(), d = DIR[String(m[3] || '').split(/\s+/)[0].toLowerCase()] || null;
        return { route: (/^I$|^INTERSTATE/.test(t) ? 'I' : /^US/.test(t) ? 'U' : 'S') + m[2].toUpperCase(), dir: d };
    }
    const n = s.toLowerCase().replace(/[.'’]/g, '').split(/[\s-]+/).map((w) => SHORT[w] || w).join(' ').trim();
    return n ? { name: n } : null;
}
/** The phone's words for a turn: "I-94 East to Milwaukee", "WIS-190 East\nCapitol Dr" */
const words = (text) => String(text || '').split(/\n|\/|;|,|\s+to(?:ward)?\s+/i).map(word).filter(Boolean);
const bare = (n) => n.replace(/^[nsew] /, '').replace(/ [nsew]$/, '');
/** How well a sign (its list of words) fits the turn's: 0 not at all; a route the other way counts against it */
function fitOf(want, sign) {
    let pts = 0;
    want.forEach((w) => {
        let best = 0;
        sign.forEach((s) => {
            if (w.route && s.route === w.route) best = Math.max(best, !w.dir || !s.dir ? 4 : w.dir === s.dir ? 6 : 0.5);
            else if (w.name && s.name) best = Math.max(best, w.name === s.name ? 4 : bare(w.name) === bare(s.name) ? 3 : 0);
        });
        pts += best;
    });
    return pts;
}
const metresBetween = (a, lat, lon) => { const k = Math.PI / 180, x = (lon - a.lon) * k * Math.cos((lat + a.lat) / 2 * k), y = (lat - a.lat) * k; return Math.hypot(x, y) * 6371000; };

class Exits {
    /** o: { data: pack-like { json(name) } }, or { dir } the app's folder */
    constructor(o) { this.o = o || {}; this.tiles = new Map(); }
    _data() {
        if (this.o.data) return this.o.data;
        if (this.data === undefined) {
            this.data = null;
            const at = [path.join(__dirname, 'exits'), path.join(__dirname, 'data', 'exits'), path.join(__dirname, '..', 'data', 'exits')].filter((d) => fs.existsSync(d + '.pack') || fs.existsSync(d) && fs.statSync(d).isDirectory())[0];
            if (at) { try { this.data = require('./kit/pack').open(at); } catch (e) { /* no numbers */ } }
        }
        return this.data;
    }
    _tile(la, lo) {
        const k = la + '_' + lo;
        if (!this.tiles.has(k)) {
            let v = []; const d = this._data();
            try { const r = d && d.json(k + '.json'); if (Array.isArray(r)) v = r.map((e) => ({ lat: la + e[0] / 1e5, lon: lo + e[1] / 1e5, ref: e[2], sign: e[3].map(word).filter(Boolean) })); } catch (e) { /* none here */ }
            this.tiles.set(k, v);
            if (this.tiles.size > 6) this.tiles.delete(this.tiles.keys().next().value);
        }
        return this.tiles.get(k);
    }
    find(pos, metres, text) {
        const want = words(text);
        if (!pos || !(metres >= 0) || metres > 12000 || !want.length) return null;
        const far = metres * 1.06 + 260, r = far / 111000, rl = r / Math.max(0.2, Math.cos(pos.lat * Math.PI / 180)), L = [];
        for (let la = Math.floor(pos.lat - r); la <= Math.floor(pos.lat + r); la++) for (let lo = Math.floor(pos.lon - rl); lo <= Math.floor(pos.lon + rl); lo++) this._tile(la, lo).forEach((e) => {
            const d = metresBetween(pos, e.lat, e.lon);
            // (a road bends: the exit may be nearer in a straight line than along it, never much further)
            if (d > far || d < metres * 0.55 - 400) return;
            const p = fitOf(want, e.sign);
            if (p >= 3) L.push({ ref: e.ref, p, off: Math.abs(d - metres) });
        });
        if (!L.length) return null;
        const top = Math.max.apply(null, L.map((x) => x.p)), S = L.filter((x) => x.p >= top - 0.01).sort((a, b) => a.off - b.off), one = S[0];
        // another number that fits as well, about as far: not sure, none said
        const other = S.filter((x) => x.ref !== one.ref)[0];
        return other && other.off < one.off + Math.max(250, metres * 0.12) ? null : one.ref;
    }
}
module.exports = { Exits, word, words, fitOf };
