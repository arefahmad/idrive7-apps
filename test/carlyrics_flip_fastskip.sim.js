// A simulation of Car Lyrics' cover flip under fast skips (mirrors main.js flipNow / setBack / artFor slots / flipFace):
// no edge jumps beyond the flip's own motion, no other picture except edge on, the visible face's slot holds its picture.
// node test/carlyrics_flip_fastskip.sim.js  (exit 1 on a glitch)
// mirrors main.js: flipNow / setBack (flip part) / artFor slot choice / flipFace edge math
const FLIP_MS = 600, FLIP_PERSP = 0.17, FLIP_LIFT = 0.06, s = 400;
const easeOut = (e) => 1 - Math.pow(1 - Math.max(0, Math.min(1, e)), 3);
const easeInOut = (e) => { e = Math.max(0, Math.min(1, e)); return e < 0.5 ? 4 * e * e * e : 1 - Math.pow(-2 * e + 2, 3) / 2; };
let slide = null, back = { a: null, song: null }, slots = [null, null];
const flipNow = (now) => { if (!slide || now - slide.at >= slide.ms) return null; const u = (now - slide.at) / slide.ms; const e = slide.th0 === 0 ? easeInOut(u) : easeOut(u), th = slide.th0 + (Math.PI - slide.th0) * e; return { th, front: th < Math.PI / 2 }; };
function upload(cover, now) { const fr = flipNow(now), vis = fr && fr.front ? slide.prev.a : back.a; const k = vis && vis.slot === 0 ? 1 : 0; slots[k] = cover.name; cover.slot = k; }
function setBack(cover, dir, now) {
  if (back.a && back.song !== cover.name) {
    const run = flipNow(now);
    if (run && run.front) {} else if (run) { const th0 = run.th - Math.PI; slide = { dir: slide.dir, at: now, th0, ms: Math.max(320, FLIP_MS * (Math.PI - th0) / Math.PI), prev: { a: back.a } }; }
    else slide = { dir, at: now, th0: 0, ms: FLIP_MS, prev: { a: back.a } };
  }
  back = { a: cover, song: cover.name };
}
function edges(now) {   // the visible face and its left/right screen x
  const run = flipNow(now);
  if (!run) return { face: back.a.name, l: -s / 2, r: s / 2 };
  const ang = run.front ? run.th : run.th - Math.PI, co = Math.cos(ang), si = Math.sin(ang), L = 1 - FLIP_LIFT * Math.sin(Math.max(0, run.th));
  const x = (X) => { const d = -FLIP_PERSP * (2 * X / s) * si * slide.dir; return X * co / (1 + d) * L; };
  return { face: (run.front ? slide.prev.a : back.a).name, l: x(-s / 2), r: x(s / 2), co };
}
const scenarios = {
  'single next': [[0, 1]],
  'next twice, 2nd mid-first-half (150 ms)': [[0, 1], [150, 1]],
  'next twice, 2nd mid-second-half (420 ms)': [[0, 1], [420, 1]],
  'three fast (0, 200, 380 ms)': [[0, 1], [200, 1], [380, 1]],
  'next then back at 450 ms': [[0, 1], [450, -1]],
  'five, 120 ms apart': [[0, 1], [120, 1], [240, 1], [360, 1], [480, 1]],
};
let bad = 0;
for (const [name, skips] of Object.entries(scenarios)) {
  slide = null; slots = [null, null]; let n = 0;
  const A = { name: 'S0' }; upload(A, -5000); back = { a: A, song: 'S0' };
  let prev = edges(-1), worst = 0, slotErr = 0, i = 0;
  for (let t = 0; t <= 2500; t += 1000 / 60) {
    while (i < skips.length && skips[i][0] <= t) { const c = { name: 'S' + (++n) }; upload(c, t); setBack(c, skips[i][1], t); i++; }
    const e = edges(t);
    // a jump: an edge moving more than 18 % of the cover in one frame, while the same face shows (a face change at edge-on is the flip itself)
    if (e.face === prev.face) worst = Math.max(worst, Math.abs(e.l - prev.l), Math.abs(e.r - prev.r));
    // another picture is fine only edge on (the turn's middle); anywhere else it's a pop
    else if ((prev.co === undefined ? 1 : prev.co) > 0.25 || (e.co === undefined ? 1 : e.co) > 0.25) slotErr += 100;
    const run = flipNow(t), fa = run ? (run.front ? slide.prev.a : back.a) : back.a;
    if (slots[fa.slot] !== fa.name) slotErr++;
    prev = e;
  }
  const ok = worst < s * 0.18 && !slotErr;
  if (!ok) bad++;
  console.log((ok ? 'ok   ' : 'FAIL ') + name.padEnd(44) + ' biggest edge step ' + (worst / s * 100).toFixed(1) + ' % of the cover, wrong-picture frames ' + slotErr + ', last face ' + edges(2500).face);
}
process.exit(bad ? 1 : 0);
