'use strict';
// navglass.js: the glass directions bar. The normal map and the strip stay until the new map has its picture, and come back whatever stops.
const assert = require('assert'), path = require('path'), fs = require('fs'), Module = require('module'), R = path.join(__dirname, '..');
const res0 = Module._resolveFilename;
Module._resolveFilename = function (q, parent, ...a) { if (q === './kit/canvas') return res0.call(this, path.join(R, 'kit/runtime/canvas.js'), parent, ...a); return res0.call(this, q, parent, ...a); };
const G = require('../apps/aref_eta/eta/navglass.js'), F = require(path.join(R, 'kit/runtime/fonts.js')), P = require(path.join(R, 'kit/runtime/pack.js'));
const src = P.open(path.join(R, 'apps/aref_eta/data/fonts')); F.register('tb', src.json('cl_bold.json')); F.register('tm', src.json('cl_med.json')); const fonts = { bold: 'tb', med: 'tm' };
const ETA = [{ v: '6:01', u: 'arrival', label: 'arrival' }, { v: '8', u: 'min', label: 'min' }, { v: '4.5', u: 'mi', label: 'mi' }], TURN = { kind: 'slight_right', exit_deg: 0, distance: '0.5 mi', road: 'W Becher St' };
/* the outline: 32 points at most, round all the way, clear of what BMW draws */
const O = G.outline(1), C = G.outline(0); assert(O.length <= 32 && C.length === O.length);
const inside = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const a = p[j], b = p[i]; if ((b[1] > y) !== (a[1] > y) && x < (a[0] - b[0]) * (y - b[1]) / (a[1] - b[1]) + b[0]) c = !c; } return c; };
[[506, 577], [594, 577], [594, 640], [1222, 668], [1222, 695], [636, 680], [1378, 300], [1376, 420], [1368, 490]].forEach((q) => assert(!inside(O, q[0], q[1]), 'BMW\'s sign, belts and COMFORT are clear: ' + q));
assert(inside(O, 957, 715) && inside(O, 740, 600) && inside(O, 1190, 600) && !inside(C, 957, 640), 'open it runs down behind the bar, closed it ends above it');
O.forEach((b, i) => { const a = O[(i + O.length - 1) % O.length], c = O[(i + 1) % O.length], t = Math.abs(Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]))); if (b[1] > 300 && b[1] < 715) assert(t < 0.5, 'no corner at ' + b + ': ' + t); });
const s = G.LAYOUT.safe; assert(s.x >= 0 && s.y >= 0 && s.x + s.w <= G.LAYOUT.w && s.y + s.h <= G.LAYOUT.h && G.LAYOUT.w % 8 === 0 && G.LAYOUT.h % 4 === 0 && G.HOST.y + s.y + s.h < G.BAR.y, 'the arrow above the bar');
/* the words */
const ink = (d, x0, x1) => { let n = 0; for (let y = 0; y < 72; y++) for (let x = x0; x < x1; x++) n += d.data[(y * d.w + x) * 4 + 3] > 100; return n; };
let d = G.draw(TURN, ETA, fonts); assert(d.w === 506 && ink(d, 10, 62) > 300 && ink(d, 70, 246) > 300 && ink(d, 262, 490) > 300 && ink(d, 0, 8) === 0 && ink(d, 498, 506) === 0 && ink(d, 247, 251) === 0, 'all of it, inside the glass');
d = G.draw(Object.assign({}, TURN, { distance: '1,250 ft', road: 'Martin Luther King Jr Memorial Boulevard North' }), ETA, fonts); assert(ink(d, 247, 251) === 0, 'a long road is cut before the line');
d = G.draw(null, ETA, fonts); assert(d.w === 300 && ink(d, 14, 284) > 300, 'no turn: the arrival alone, a short bar');
/* the switch */
function rig(o) {
    const r = { t: 1000000, q: [], route: { eta: ETA }, map: true, foreign: false, pop: false, turn: TURN, notes: [], host: null, vis: {}, cover: false, regs: 0 }; let n = 1;
    r.cr = Object.assign({ ready: true, hostLayers: true, hostWindow: true, hostLayout: true, hostCard: true, image: (x) => { r.vis[n] = false; r.img = x; return n++; }, pixels() {}, drop: (i) => delete r.vis[i], set: (i, x) => { if (x.visible !== undefined) r.vis[i] = x.visible; }, status() {},
        host: (i, x) => { r.host = x; r.hosts = (r.hosts || 0) + 1; }, unhost: () => { r.host = null; } }, o);
    r.g = new G.NavGlass({ cr: () => r.cr, on: () => true, route: () => r.route, mapShown: () => r.map, foreign: () => r.foreign, popup: () => r.pop, fonts: () => fonts, owner: 'aref_hub', register: (a, l, cb) => { r.regs++; cb(r.regErr ? new Error('old') : null); }, note: (x) => r.notes.push(x),
        covering: (c) => { r.cover = c; }, now: () => r.t, later: (fn, ms) => r.q.push([r.t + ms, fn]), readTurn: () => r.turn, hasTool: () => !r.old });
    r.run = (ms, live) => { for (const e = r.t + ms; r.t < e;) { r.t += 20; r.q.filter((x) => x[0] <= r.t).forEach((x) => { r.q.splice(r.q.indexOf(x), 1); x[1](); }); if (r.t % 500 === 0) r.g.tick();
        if (r.host && r.t % 260 === 0) r.g.status('layer 9 video of waze-on-cluster on panel, content z 0: ' + (live === false ? 'stalled' : 'shown') + '\n  ' + (live === false ? 0 : 40) + ' sent, 0\naref_eta hosts map from its layers on panel at 864x584+526+136 from 0x0+0+0, layout aref_hub/glass, turn card; live'); } };
    r.words = () => Object.keys(r.vis).some((k) => r.vis[k]); return r;
}
let r = rig(); r.run(400); r.run(300, false); assert(r.host && !r.host.window.opened && r.host.card_w === 0 && !r.cover && !r.words(), 'asked for, and the strip and the map stay');
r.run(1500); assert(r.host.window.opened && r.host.card_w === 506 && r.host.card_top === 630 && r.host.card_bottom === 702 && r.cover && r.words() && r.host.layout === 'aref_hub/glass', 'its picture there: open, the glass, the words, the strip aside');
let h = r.hosts; r.run(5000); assert(r.hosts === h, 'nothing sent again while nothing changes');
r.turn = null; r.run(600); assert(r.host.card_w === 300 && r.words(), 'no turn: a short bar'); r.turn = TURN; r.run(600); assert(r.host.card_w === 506);
r.pop = true; r.run(300); assert(r.host && !r.host.window.opened && r.host.card_w === 0 && !r.words() && !r.cover, 'BMW\'s pop-up: the map draws up, no glass'); r.pop = false; r.run(900); assert(r.cover && r.words() && r.host.window.opened, 'and back');
r.foreign = true; r.run(500); assert(!r.host && !r.words() && !r.cover, 'Sport\'s theme: all given back'); r.foreign = false; r.run(3000); assert(r.cover && r.words(), 'and back in Comfort');
r.run(2500, false); assert(!r.host && !r.cover, 'the map stops: the normal one'); r = rig(); r.run(1500); r.route = null; r.run(500); assert(!r.host && !r.words() && !r.cover, 'no route: gone');
r = rig(); r.run(9000, false); assert(!r.host && !r.cover && /no picture/.test(r.notes.join()), 'never a picture: the normal map'); h = r.hosts; r.run(60000, false); assert(r.hosts === h, 'and not tried again and again');
r = rig({ hostLayout: false }); r.run(3000); assert(!r.host && !r.cover, 'an older cluster tool: nothing changes'); r = rig(); r.old = true; r.run(3000); assert(!r.host && !r.cover && /newer/.test(r.notes.join()), 'Maps on cluster not updated yet: nothing changes'); r = rig(); r.route = null; r.run(1000); assert(r.regs === 1 && !r.host, 'the layout is there before the first route'); r = rig(); r.regErr = true; r.run(3000); assert(!r.host && !r.cover && r.regs === 1);
r = rig(); r.run(1500); r.cr.ready = false; r.run(500); assert(!r.cover, 'the cluster tool gone: the strip\'s turn');
console.log('eta_navglass: ok'); process.exit(0);
