'use strict';
// navpill.js: the glass directions pill. What it says for each turn and lane picture, when it is up, how it comes and goes round BMW's pop-ups, that nothing old
// stays on it, and that the plain strip takes over when a part is missing. The lanes: a recorded drive with Apple Maps (kit-cmg's fixture).
//   node -r ./tools/node8_shim.js test/eta_navpill.test.js
const fs = require('fs'), path = require('path'), assert = require('assert'), Module = require('module'), R = path.join(__dirname, '..');
const res = Module._resolveFilename; Module._resolveFilename = function (q, p, ...a) { const k = /^\.\/kit\/([\w-]+)$/.exec(q); return res.call(this, k ? path.join(R, 'kit/runtime/' + k[1] + '.js') : q, p, ...a); };
const P = require('../apps/aref_eta/eta/navpill.js'), F = require(path.join(R, 'kit/runtime/fonts.js'));
let bad = 0; const ok = (c, n, m) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (m !== undefined ? '  (' + m + ')' : '')); if (!c) bad++; };
const fonts = { bold: 'bold', med: 'label' }, ETA = [{ v: '8:45', label: 'arrival', k: 'arrival' }, { v: '16', label: 'min', k: 'min', c: 'green' }, { v: '15', label: 'mi', k: 'dist' }];
/* ---- a stand-in cluster and clock ---- */
function rig(x) {
    const r = { t: 1e6, q: [], up: false, notes: [], on: true, route: { eta: ETA }, map: true, foreign: false, pop: false, turn: { kind: 'right', exit_deg: 0, distance: '0.8 mi', road: 'S 27th St' }, lane: undefined, glass: Buffer.alloc(4608, 90), tool: true, owned: [], u: {}, sent: 0, upd: 0, vis: false, writes: [] };
    const L = {}; let id = 1;
    r.cr = { ready: true, asset: (o) => { L[id] = o; return id++; }, effect: (o) => { L[id] = o; r.fx = id; r.fs = o.fs; return id++; }, bind() {}, uniform: (a, n, v) => { r.u[n] = v[0]; }, set: (a, o) => { if (o.visible !== undefined) r.vis = o.visible; }, pixels: (a, rects, px) => { r.sent += px.length; r.writes.push([a, rects, px.length]); }, stop() {}, animate: (a, o) => { const k = o.keys.split(' ').pop().split(':'); r.u[o.name] = Number(k[1]); r.upd++; return r.upd; } };
    const later = (f, ms) => { const e = { at: r.t + ms, f }; r.q.push(e); return e; };
    r.run = (ms) => { const end = r.t + ms; for (;;) { r.q.sort((a, b) => a.at - b.at); if (!r.q.length || r.q[0].at > end) break; const e = r.q.shift(); r.t = Math.max(r.t, e.at); e.f(); } r.t = end; };
    r.p = new P.NavPill(Object.assign({ cr: () => r.cr, on: () => r.on, route: () => r.route, mapShown: () => r.map, foreign: () => r.foreign, popup: () => r.pop, fonts: () => fonts, lanes: () => r.lane, changed: () => { r.changed = (r.changed || 0) + 1; r.p.tick(); }, note: (s) => r.notes.push(s), now: () => r.t, later, readTurn: () => r.turn, readGlass: () => r.glass, tool: () => r.tool, own: (o) => r.owned.push(o) }, x));
    r.tick = (ms) => { for (let k = 0; k < (ms || 500) / 500; k++) { r.p.tick(); r.run(500); } };
    return r;
}
(async () => {
    /* ---- the lanes of a real drive ---- */
    const rows = fs.readFileSync(path.join(R, 'kit-cmg/tools/fixtures/redline-nav-carplay-2026-11-09.txt'), 'utf8').trim().split('\n').map((l) => /nav: (\S+) (?:(\S+) )?= (.*)$/.exec(l)).filter((m) => m && m[2] === 'currentLaneGuiding').map((m) => JSON.parse(m[3]));
    const seen = {}; rows.forEach((v) => { const l = P.lanes(v); seen[l ? l.map((q) => (q.on ? '*' : '') + (q.go.join('+') || '-') + (q.more.length ? '/' + q.more.join('+') : '')).join(' ') : 'none'] = 1; });
    ok(Object.keys(seen).sort().join(' | ') === ['none', '-/LEFT *RIGHT/STRAIGHT_ON', '*SLIGHT_LEFT -/STRAIGHT_ON -/STRAIGHT_ON', '*STRAIGHT_ON *STRAIGHT_ON -/RIGHT', '*STRAIGHT_ON -/RIGHT', '-/STRAIGHT_ON *RIGHT/UTURN_RIGHT'].sort().join(' | '), 'lanes: the drive\'s five pictures, and none', rows.length + ' messages');
    ok(P.lanes({ rows: [] }) === null && P.lanes(null) === null && P.lanes({ rows: [{ lanes: [{ otherDirections: [1] }, { otherDirections: [5] }] }] }) === null, 'lanes: none, or nothing that says which to take: none shown');
    const many = P.lanes({ rows: [{ lanes: Array.from({ length: 12 }, (x, i) => ({ directionToFollow: i >= 9 ? 5 : 0, otherDirections: i < 9 ? [1] : [], isHighlighted: i >= 9 })) }] }); ok(many.length === 8 && many.slice(5).every((l) => l.on), 'lanes: of twelve, the eight round the ones to take');
    ok(Math.round(P.metres('350 ft')) === 107 && Math.round(P.metres('0.8 mi')) === 1287 && P.metres('200 m') === 200 && P.metres('') === null && P.metres('now') === null, 'distances read');
    /* ---- up and down ---- */
    let r = rig(); r.tick(); ok(r.p.covers() && r.vis && r.u.u_a === 1 && r.u.u_h === P.HN && r.u.u_on === 1, 'a route: up, with the map in its glass');
    const first = r.sent; r.tick(3000); ok(r.sent === first, 'nothing changed: nothing sent');
    r.turn = Object.assign({}, r.turn, { distance: '0.7 mi' }); r.run(200); ok(r.sent - first > 0 && r.sent - first < 30000, 'a new distance: within 0.2 s, only what changed', r.sent - first + ' bytes');
    r.turn = Object.assign({}, r.turn, { distance: '900 ft' }); r.run(900); ok(r.p.size === 'near' && r.u.u_h === P.HT && r.u.u_t === 1, 'close to the turn: it grows');
    r.turn = Object.assign({}, r.turn, { distance: '1200 ft' }); r.run(900); ok(r.p.size === 'near', 'a little further again: no flicker');
    r.turn = { kind: 'left', exit_deg: 0, distance: '2.1 mi', road: 'Main St' }; r.run(900); ok(r.p.size === 'normal' && r.u.u_h === P.HN, 'the turn is done: small again, the next one on it');
    r.lane = rows.filter((v) => P.lanes(v))[0]; r.run(900); ok(r.p.size === 'lanes' && r.u.u_h === P.HL, 'the phone shows lanes: it grows up'); const l1 = r.lane;
    r.turn = Object.assign({}, r.turn, { distance: '500 ft' }); r.run(900); ok(r.p.size === 'lanes', 'lanes go before the big turn');
    r.run(3000); r.turn = { kind: 'right', exit_deg: 0, distance: '3 mi', road: 'Next Ave' }; r.run(900); ok(r.p.size === 'normal', 'the next turn: the last one\'s lanes do not stay, though the car said nothing');
    r.lane = Object.assign({}, l1); r.run(900); ok(r.p.size === 'lanes', 'new lanes show'); r.lane = { rows: [] }; r.run(900); ok(r.p.size === 'normal', 'the phone takes them away: gone');
    r.pop = true; r.p.tick(); ok(!r.p.covers() && r.u.u_a === 0, 'a BMW pop-up: fading out at once'); r.run(100); ok(r.vis, '...faded, not cut'); r.run(200); ok(!r.vis, '...then gone');
    r.turn = Object.assign({}, r.turn, { distance: '2.5 mi' }); r.tick(2000); ok(!r.vis, 'it stays away while the pop-up is there'); r.pop = false; r.p.tick(); ok(r.p.covers() && r.vis && r.u.u_a === 1 && /2\.5 mi/.test(r.p.key), 'the pop-up gone: back, with the newest distance');
    r.pop = true; r.p.tick(); r.run(50); r.pop = false; r.p.tick(); r.run(2000); ok(r.vis && r.u.u_a === 1, 'a pop-up for a moment only: still there after');
    r.turn = null; r.run(900); ok(r.p.covers() && r.p.size === 'normal', 'no turn known: the arrival alone'); r.route = null; r.tick(1000); ok(!r.p.covers() && !r.vis, 'the route over: gone');
    for (const [k, v, why] of [['map', false, 'the map goes'], ['foreign', true, 'Sport\'s cluster'], ['on', false, 'switched off'], ['tool', false, 'an older map tool']]) { const q = rig(); q.tick(); q[k] = v; q.tick(1000); ok(!q.p.covers() && !q.vis, why + ': the pill goes, the strip has its place'); if (k === 'on' || k === 'tool') ok(q.owned.pop() === false, '...and the map tool shows its own card again'); else ok(q.owned.pop() === true, '...the map tool still knows whose directions they are'); }
    r = rig(); r.glass = null; r.tick(); ok(r.p.covers() && r.u.u_on === 0, 'no picture of the map: plain dark glass'); r.glass = Buffer.alloc(4608, 7); r.run(300); ok(r.u.u_on === 1, '...till it comes');
    r.tick(); const old = r.cr; r.cr = Object.assign({}, old); r.tick(1000); ok(r.p.covers() && r.vis, 'the cluster tool started anew: made again'); r.cr = null; r.tick(1000); ok(!r.p.covers(), 'the cluster tool gone: no error');
    /* ---- many changes at once: the last one is what stands ---- */
    r = rig(); r.tick(); for (let i = 0; i < 40; i++) { r.turn = { kind: i % 2 ? 'left' : 'right', exit_deg: 0, distance: i % 3 ? '300 ft' : '1.' + i % 10 + ' mi', road: 'Road ' + i }; r.run(70); } r.turn = { kind: 'straight', exit_deg: 0, distance: '4 mi', road: 'Last Rd' }; r.run(1500); ok(r.p.size === 'normal' && r.u.u_h === P.HN && r.u.u_t === 1 && r.u.u_a === 1 && /Last Rd/.test(r.p.key) && !r.p.next, 'forty changes in three seconds: the last stands, whole');
    /* ---- Jan 1, from his first drive with it ---- */
    r = rig(); r.turn = { kind: 'exit_right', exit_deg: 0, distance: '0.8 mi', road: 'Mayfair Rd', exit: '39', text: 'Take exit 39' }; r.tick(); ok(JSON.parse(r.p.key).turn.exit === '39', 'an exit: its number is on it');
    ok(r.u.u_w === P.W, 'low: as wide as the gap in BMW\'s line'); r.turn = Object.assign({}, r.turn, { distance: '900 ft' }); r.run(900); ok(r.p.size === 'near' && r.u.u_w === P.widthOf('near') && P.widthOf('near') < P.W, 'taller: narrower, beside the line\'s tips');
    r.turn = Object.assign({}, r.turn, { exit: '12; x' }); r.run(200); ok(JSON.parse(r.p.key).turn.exit === '', 'a number that is none: left out');
    { const q = rig(); q.tick(); let n = 0; const px = q.cr.pixels; q.cr.pixels = function () { n++; return px.apply(this, arguments); }; for (let i = 0; i < 20; i++) { q.glass = Buffer.alloc(4608, i); q.run(50); } ok(n >= 17, 'the glass follows each picture of the map', n + ' of 20 in a second'); }
    r = rig(); r.turn = { kind: 'left', exit_deg: 0, distance: '500 ft', road: '' }; r.tick(1500); ok(r.p.size === 'normal', 'a distance alone: the low pill, not the large size');
    { let q = 0; r = rig({}); r.p.o.exit = (w, m) => { q++; return m < 1500 ? '76A' : null; }; r.turn = { kind: 'exit_right', exit_deg: 0, distance: '2 mi', road: 'WIS-190 East\nCapitol Dr', text: 'WIS-190 East\nCapitol Dr' }; r.tick(3000); ok(!JSON.parse(r.p.key).turn.exit && q >= 2 && q <= 5, 'an exit not sure yet: no number, asked again once a second', q);
        r.turn = Object.assign({}, r.turn, { distance: '0.8 mi' }); r.tick(1500); ok(JSON.parse(r.p.key).turn.exit === '76A', 'sure: on it'); const was = q; r.turn = Object.assign({}, r.turn, { distance: '0.7 mi' }); r.tick(3000); ok(q === was && JSON.parse(r.p.key).turn.exit === '76A', 'kept for this turn, not asked again');
        r.turn = { kind: 'right', exit_deg: 0, distance: '0.2 mi', road: 'N Main St', text: '' }; r.tick(1500); ok(!JSON.parse(r.p.key).turn.exit && q === was, 'the next turn: no number, and a street is not looked up'); }
    /* ---- found by the bug check ---- */
    r = rig(); r.tick(); const V = (d) => Object.assign({}, r.turn, { distance: d }); let painted = null; const w0 = r.p._words.bind(r.p), dr = []; r.p._words = (d) => { painted = r.p.key; w0(d); dr.push(Buffer.from(r.p.px)); };
    r.lane = rows.filter((v) => P.lanes(v))[0]; r.p.tick(); r.run(40); r.turn = V('0.7 mi'); r.p.tick(); r.run(900); const want = P.draw({ size: 'lanes', turn: r.turn, lanes: P.lanes(r.lane), eta: ETA }, fonts).d; ok(Buffer.from(want.buffer, want.byteOffset, want.length).equals(r.p.px), 'a distance that changes while it grows: the new one stands');
    { const live = {}; let k = 0; r = rig(); const an = r.cr; an.animate = (a, o) => { live[++k] = o.name; r.u[o.name] = Number(o.keys.split(' ').pop().split(':')[1]); return k; }; an.stop = (a, id) => { delete live[id]; }; const un = an.uniform; an.uniform = (a, n, v) => { if (Object.keys(live).every((i) => live[i] !== n)) un(a, n, v); };
        r.tick(); r.lane = rows.filter((v) => P.lanes(v))[0]; r.p.tick(); r.run(30); r.route = null; r.p.tick(); r.run(20); r.route = { eta: ETA }; r.p.tick(); r.run(1500); ok(r.u.u_t === 1 && r.u.u_a === 1 && r.u.u_h === P.HL && !Object.keys(live).length, 'the route blinks while it grows: the words are there, nothing left running', JSON.stringify(r.u) + Object.keys(live).length); }
    ok(Math.round(P.metres('1,250 ft')) === 381 && Math.round(P.metres('1,5 km')) === 1500, 'a thousand feet is not one');
    r = rig(); r.tick(); r.route = null; r.tick(5000); ok(r.owned[r.owned.length - 1] === true, 'no arrival numbers for a moment: the other card does not blink in'); r.tick(8000); ok(r.owned[r.owned.length - 1] === false, '...for long while the phone guides: it is back'); r.route = { eta: ETA }; r.tick(1000); ok(r.p.covers() && r.owned[r.owned.length - 1] === true, '...and away again with the pill');
    /* ---- every picture draws within the pill ---- */
    const big = { kind: 'slight_right', exit_deg: 0, distance: '1,250 ft', road: 'Martin Luther King Junior Memorial Drive East' }, longEta = [{ v: '12:45', label: 'arrival', k: 'arrival' }, { v: '11:59', label: 'hr', k: 'min', c: 'red' }, { v: '1,204', label: 'mi', k: 'dist' }];
    let out = 0; [['normal', P.HN], ['near', P.HT], ['lanes', P.HL]].forEach((s) => [big, null, { kind: 'x', exit_deg: 0, distance: '', road: 'Proceed to the route' }].forEach((t) => [longEta, ETA, [], ETA.slice(1, 2)].forEach((e) => { const d = P.draw({ size: s[0], turn: t, lanes: many, eta: e }, fonts).d; for (let y = 0; y < P.HM; y++) for (let x = 0; x < P.W; x++) if (d[(y * P.W + x) * 4 + 3] && (y < P.HM - s[1] + 3 || y > P.HM - 3 || x < 8 || x > P.W - 8)) out++; }))); ok(out === 0, 'the longest words and the most lanes stay inside', out);
    console.log(bad ? bad + ' FAILED' : 'all ok'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log(e.stack); process.exit(1); });
