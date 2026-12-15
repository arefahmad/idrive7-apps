// Car Lyrics: the cover turns on every skip (Dec 15), mirroring main.js follow (history, flipId) / startFlip / coverDraw
// (cov) / the stall pause in the frame loop. Checks: a turn for each skip, Previous the other way, a turn even when the
// cover is slow (its tile turns in), the turn drawn through a stall, one turn for a title whose artist comes late.
// node test/carlyrics_flip_always.sim.js  (exit 1 on a failure)
const FLIP_MS = 600;
const easeOut = (e) => 1 - Math.pow(1 - Math.max(0, Math.min(1, e)), 3);
const easeInOut = (e) => { e = Math.max(0, Math.min(1, e)); return e < 0.5 ? 4 * e * e * e : 1 - Math.pow(-2 * e + 2, 3) / 2; };
function run(events, opts) {
    opts = opts || {};
    let cur = null, songsSeen = [], songDir = 1, flipIds = 0, slide = null, flipSeen = null, cov = { key: null, a: null }, covSeenAt = 0, lastDrawAt = 0;
    const flips = [], ready = {}, mid = [];
    const flipNow = (now) => { if (!slide || now - slide.at >= slide.ms) return null; const u = (now - slide.at) / slide.ms; const e = slide.th0 === 0 ? easeInOut(u) : easeOut(u), th = slide.th0 + (Math.PI - slide.th0) * e; return { th, front: th < Math.PI / 2 }; };
    function follow(t, title, artist) {
        const key = title + '|' + artist;
        if (cur && cur.key === key) return;
        const fix = cur && cur.title === title && t - cur.since < 2000;
        if (fix) songsSeen.pop();
        if (fix) songsSeen.push(key);
        else if (songsSeen.length >= 2 && songsSeen[songsSeen.length - 2] === key) { songDir = -1; songsSeen.pop(); }
        else { songDir = 1; songsSeen.push(key); }
        cur = { key, title, since: t, flipId: fix ? cur.flipId : ++flipIds };
    }
    function startFlip(now) {
        const r = flipNow(now);
        if (r && r.front) return;
        if (r) { const th0 = r.th - Math.PI; slide = { dir: slide.dir, at: now, th0, ms: Math.max(320, FLIP_MS * (Math.PI - th0) / Math.PI), prev: { a: cov.a } }; }
        else slide = { dir: songDir, at: now, th0: 0, ms: FLIP_MS, prev: { a: cov.a } };
        flips.push({ at: now, dir: slide.dir });
    }
    let i = 0;
    for (let t = 0; t <= (opts.end || 4000); t += 1000 / 60) {
        while (i < events.length && events[i].at <= t) { const e = events[i++]; follow(t, e.title, e.artist || 'X'); ready[e.title + '|' + (e.artist || 'X')] = t + (e.coverMs || 0); }
        if (opts.stall && t > opts.stall[0] && t < opts.stall[0] + opts.stall[1]) continue;     // no frame drawn
        if (slide && lastDrawAt && lastDrawAt < slide.at + slide.ms && t - lastDrawAt > 80) slide.at += t - lastDrawAt - 33;
        lastDrawAt = t;
        if (!cur) continue;
        if (cur.flipId !== flipSeen) { if (flipSeen !== null && cov.key && t - covSeenAt < 3000) startFlip(t); flipSeen = cur.flipId; }
        const a = t >= ready[cur.key] ? { name: cur.key } : null, r = flipNow(t);
        if (r) mid.push(r.th);
        covSeenAt = t;
        cov = { key: a ? a.name : 'tile:' + cur.key, a };
    }
    return { flips, mid };
}
let bad = 0;
const check = (ok, name, more) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (more ? '  (' + more + ')' : '')); if (!ok) bad++; };
let r;
r = run([{ at: 0, title: 'A' }, { at: 1000, title: 'B' }, { at: 2000, title: 'C' }, { at: 3000, title: 'B' }]);
check(r.flips.length === 3 && r.flips.map((f) => f.dir).join() === '1,1,-1', 'next, next, previous: three turns, the last one the other way', JSON.stringify(r.flips.map((f) => f.dir)));
r = run([{ at: 0, title: 'A' }, { at: 1000, title: 'B', coverMs: 2500 }]);
check(r.flips.length === 1 && Math.abs(r.flips[0].at - 1000) < 20, 'a slow cover (2.5 s): it still turns at once (its tile turns in)', 'turn at ' + (r.flips[0] && Math.round(r.flips[0].at)) + ' ms');
r = run([{ at: 0, title: 'A' }, { at: 1000, title: 'B' }], { stall: [1050, 900] });
check(r.mid.length >= 25, 'a 900 ms stall right after the skip: the turn is still drawn', r.mid.length + ' frames mid-turn');
r = run([{ at: 0, title: 'A', artist: 'P' }, { at: 1000, title: 'B', artist: 'P' }, { at: 1100, title: 'B', artist: 'Q' }, { at: 2500, title: 'A', artist: 'P' }]);
check(r.flips.length === 2 && r.flips[1].dir === -1, 'a title whose artist comes 100 ms late: one turn, and Previous still goes back', JSON.stringify(r.flips.map((f) => f.dir)));
r = run([{ at: 0, title: 'A' }, { at: 1000, title: 'B' }, { at: 1150, title: 'C' }, { at: 1420, title: 'D' }]);
check(r.flips.length >= 2 && r.mid.length > 40, 'fast skips: one continuous turn carried on', r.flips.length + ' turn starts');
process.exit(bad ? 1 : 0);
