'use strict';
// Drive Replay (apps/aref_replay/replay.js), with fake signals, a fake clock and a real temp folder:
//   /opt/node8/node-v8.16.2-linux-x64/bin/node -r ./tools/node8_shim.js test/replay.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Replay, coords, summarize, PART, MAX_UNSENT } = require(path.join(__dirname, '..', 'apps', 'aref_replay', 'replay.js'));

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const S = 1000, M = 60000;
const CFG = { host: 'home.example', path: '/car/event', key: 'k1' };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'replay-test-'));
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** A Replay on a temp folder; time and the car are ours. */
function rig(o) {
    o = o || {};
    const r = { dir: o.dir || tmp(), t: 1700000000000, posts: [], answer: o.answer || 'ok', cfg: o.cfg === undefined ? CFG : o.cfg, set: { record: true }, logs: [], lat: 52.0, lon: -30.0, speed: 0, rpm: 0 };
    r.log = { info: (s) => r.logs.push(s), warn: (s) => r.logs.push(s) };
    r.rp = new Replay({
        dataDir: r.dir, readConfig: () => r.cfg, setting: (k) => r.set[k], log: r.log, online: () => r.online !== false,
        request: (m, host, p, headers, body) => {
            const b = JSON.parse(body);
            r.posts.push({ m: m, host: host, path: p, headers: headers, body: b });
            if (typeof r.answer === 'function') return r.answer(b);
            if (r.answer === 'down') return Promise.reject(new Error('offline'));
            return Promise.resolve({ status: r.answer === 'ok' ? 200 : 503 });
        },
    });
    // one second: the car moves (speed km/h, about speed/3.6 m north), the position and the car data arrive, the app ticks
    r.step = async (n, speed, rpm, g) => {
        for (let i = 0; i < n; i++) {
            r.t += S; r.speed = speed; r.rpm = rpm; r.lat += (speed / 3.6) / 111000;
            r.rp.position({ coordinatesValid: true, latitude: r.lat, longitude: r.lon, heightValid: false, height: 0 }, r.t);
            r.rp.feedCar({ speed: speed, rpm: rpm, gLat: g ? g[0] : 0.05, gLong: g ? g[1] : -0.1 });
            await r.rp.tick(r.t);
        }
    };
    return r;
}
const files = (dir) => fs.readdirSync(dir).filter((n) => /^replay_drive_.*\.json$/.test(n));

test('bad coordinates are never accepted; good ones are, nested or scaled', () => {
    assert.strictEqual(coords({ latitude: 91, longitude: 10 }), null);
    assert.strictEqual(coords({ latitude: 40, longitude: 181 }), null);
    assert.strictEqual(coords({ latitude: NaN, longitude: 10 }), null);
    assert.strictEqual(coords({ latitude: Infinity, longitude: 10 }), null);
    assert.strictEqual(coords({ latitude: 0, longitude: 0 }), null);
    assert.strictEqual(coords({ latitude: '52.0', longitude: '-30.0' }), null);
    assert.strictEqual(coords({ coordinatesValid: false, latitude: 52, longitude: -30 }), null);
    assert.strictEqual(coords({ latitude: 52 }), null);
    assert.strictEqual(coords(null), null);
    assert.strictEqual(coords(undefined), null);
    assert.strictEqual(coords('52,-30'), null);
    assert.deepStrictEqual(coords({ coordinatesValid: true, latitude: 52.04, longitude: -30.9 }), { lat: 52.04, lon: -30.9 });
    assert.deepStrictEqual(coords({ heading: 90, location: { wgs84Coordinate3D: { latitude: 52.04, longitude: -30.9 } } }), { lat: 52.04, lon: -30.9 });
    const sc = coords({ latitude: 520400000, longitude: -309000000 });      // 1e-7 degrees
    assert.ok(Math.abs(sc.lat - 52.04) < 1e-9 && Math.abs(sc.lon + 30.9) < 1e-9);
    assert.strictEqual(coords({ latitude: 4304000000.5, longitude: -30.9 }), null);
});

test('a bad position is not recorded: no point without a good, fresh fix', async () => {
    const r = rig();
    r.rp.position({ latitude: 999, longitude: 10 }, r.t);
    r.t += S; r.rp.feedCar({ speed: 50, rpm: 2000 }); await r.rp.tick(r.t);
    r.t += S; r.rp.feedCar({ speed: 50, rpm: 2000 }); await r.rp.tick(r.t);
    assert.strictEqual(r.rp.drive.points.length, 0);
    r.rp.position({ latitude: 52, longitude: -30 }, r.t - 30 * S);          // a fix from 30 s ago
    r.t += S; await r.rp.tick(r.t);
    assert.strictEqual(r.rp.drive.points.length, 0);
});

test('a drive: a point a second moving, one per 5 s stopped, ends after 3 min standing with the engine off, then posts', async () => {
    const r = rig();
    await r.step(60, 50, 2000);
    assert.strictEqual(r.rp.snapshot().driving, true);
    assert.strictEqual(r.rp.drive.points.length, 60);
    await r.step(20, 0, 800);                      // a red light, the engine on
    const stoppedPts = r.rp.drive.points.length - 60;
    assert.strictEqual(stoppedPts, 4, 'one per 5 s');
    await r.step(10 * 60, 0, 800);                 // ten minutes standing with the engine running: still the same drive
    assert.strictEqual(r.rp.snapshot().driving, true);
    await r.step(3 * 60 + 2, 0, 0);                // the engine off
    assert.strictEqual(r.rp.snapshot().driving, false);
    await wait(50); await r.step(1, 0, 0); await wait(50);
    assert.strictEqual(r.posts.length, 1);
    const b = r.posts[0].body;
    assert.deepStrictEqual([b.type, b.part, b.parts], ['drive', 1, 1]);
    assert.ok(b.id && b.start && b.end > b.start);
    assert.strictEqual(b.points[0].length, 6);
    assert.strictEqual(b.points[0][0], 0);
    assert.strictEqual(b.points[0][3], 50);
    assert.deepStrictEqual([b.points[0][4], b.points[0][5]], [0.05, -0.1]);
    assert.ok(b.points.length > 60 + 4);
    assert.deepStrictEqual([r.posts[0].host, r.posts[0].path, r.posts[0].headers['X-Car-Key']], ['home.example', '/car/event', 'k1']);
    await wait(30);
    assert.strictEqual(files(r.dir).length, 0, 'sent: the file is gone');
    const s = r.rp.snapshot();
    assert.strictEqual(s.last.sent, true);
    assert.ok(s.last.km > 0.5 && s.last.top === 50, 'distance ' + s.last.km + ' top ' + s.last.top);
});

test('over 3 min standing but the engine on: not over; under 3 min then moving: not over', async () => {
    const r = rig();
    await r.step(10, 40, 2000); await r.step(170, 0, 0); await r.step(10, 40, 2000);
    assert.strictEqual(r.rp.snapshot().driving, true);
});

test('parts of at most 1500 points, in order, each with part and parts', async () => {
    const r = rig();
    const pts = []; for (let i = 0; i < 3200; i++) pts.push([i, 52 + i * 1e-5, -30, 50, 0, 0]);
    r.rp.storeSync({ id: 'dbig', start: 1700000000000, end: 1700000000000 + 3199000, points: pts });
    await r.rp.flush(r.t);
    assert.deepStrictEqual(r.posts.map((p) => [p.body.part, p.body.parts, p.body.points.length]), [[1, 3, 1500], [2, 3, 1500], [3, 3, 200]]);
    assert.ok(r.posts.every((p) => p.body.id === 'dbig'));
    assert.strictEqual(r.posts[1].body.points[0][0], 1500);
    assert.strictEqual(PART, 1500);
    assert.strictEqual(r.rp.unsent.length, 0);
});

test('a part that fails is tried again 30 s later, from that part', async () => {
    const r = rig();
    const pts = []; for (let i = 0; i < 3200; i++) pts.push([i, 52 + i * 1e-5, -30, 50, 0, 0]);
    r.rp.storeSync({ id: 'dbig', start: 1700000000000, end: 1700000003199000, points: pts });
    let n = 0;
    r.answer = () => { n++; return Promise.resolve({ status: n === 2 ? 503 : 200 }); };
    await r.rp.flush(r.t);
    assert.deepStrictEqual(r.posts.map((p) => p.body.part), [1, 2]);
    await r.rp.flush(r.t + 10 * S);
    assert.strictEqual(r.posts.length, 2, 'not before 30 s');
    await r.rp.flush(r.t + 31 * S);
    assert.deepStrictEqual(r.posts.map((p) => p.body.part), [1, 2, 2, 3]);
    assert.strictEqual(r.rp.unsent.length, 0);
});

test('unsent drives are kept across a restart and sent when the link is there', async () => {
    const r = rig({ cfg: null });
    await r.step(30, 60, 2000); await r.step(3 * 60 + 2, 0, 0); await wait(50);
    assert.strictEqual(r.rp.snapshot().waiting, 1);
    assert.strictEqual(r.posts.length, 0);
    assert.strictEqual(r.rp.snapshot().linked, false);
    assert.strictEqual(files(r.dir).length, 1);
    const r2 = rig({ dir: r.dir });                                // the app restarts
    await r2.rp.init();
    assert.strictEqual(r2.rp.snapshot().waiting, 1);
    assert.strictEqual(r2.rp.unsent[0].id, r.rp.unsent[0].id);
    r2.online = false; await r2.rp.flush(r2.t);
    assert.strictEqual(r2.posts.length, 0, 'offline: waits');
    r2.online = true; await r2.rp.flush(r2.t);
    assert.strictEqual(r2.posts.length, 1);
    assert.ok(r2.posts[0].body.points.length >= 30);
    await wait(30);
    assert.strictEqual(files(r.dir).length, 0);
    assert.strictEqual(r2.rp.snapshot().waiting, 0);
});

test('offline: the drive waits and is sent on a later try', async () => {
    const r = rig({ answer: 'down' });
    await r.step(30, 60, 2000); await r.step(3 * 60 + 2, 0, 0); await wait(50);
    await r.step(1, 0, 0); await wait(20);
    assert.strictEqual(r.rp.snapshot().waiting, 1);
    assert.strictEqual(r.rp.snapshot().last.sent, false);
    const sentTries = r.posts.length;
    r.answer = 'ok';
    await r.step(10, 0, 0);
    assert.strictEqual(r.posts.length, sentTries, 'not before 30 s');
    await r.step(30, 0, 0); await wait(20);
    assert.strictEqual(r.rp.snapshot().waiting, 0);
    assert.strictEqual(r.rp.snapshot().last.sent, true);
});

test('a drive cut off (no end): its safety copy is found again after a restart', async () => {
    const r = rig({ cfg: null });
    await r.step(130, 60, 2000);                                   // over a minute: a safety copy is written
    await wait(50);
    assert.ok(fs.existsSync(path.join(r.dir, 'replay_active.json')));
    const r2 = rig({ dir: r.dir, cfg: null });
    await r2.rp.init();
    assert.strictEqual(r2.rp.snapshot().waiting, 1);
    assert.ok(r2.rp.unsent[0].n >= 60);
    assert.ok(!fs.existsSync(path.join(r.dir, 'replay_active.json')));
    assert.strictEqual(files(r.dir).length, 1);
});

test('the shutdown keeps the drive in progress', async () => {
    const r = rig({ cfg: null });
    await r.step(20, 60, 2000);
    r.rp.shutdown(r.t);
    assert.strictEqual(r.rp.snapshot().driving, false);
    assert.strictEqual(files(r.dir).length, 1);
    assert.strictEqual(r.rp.snapshot().waiting, 1);
});

test('at most 20 unsent drives, the newest', async () => {
    const r = rig({ cfg: null });
    for (let i = 0; i < 23; i++) r.rp.storeSync({ id: 'd' + (100 + i), start: 1700000000000 + i * 10 * M, end: 1700000000000 + i * 10 * M + M, points: [[0, 52, -30, 50, 0, 0], [60, 52.001, -30, 50, 0, 0]] });
    assert.strictEqual(r.rp.unsent.length, MAX_UNSENT);
    assert.strictEqual(r.rp.unsent[0].id, 'd103');
    await wait(50);
    assert.strictEqual(files(r.dir).length, MAX_UNSENT);
});

test('Delete unsent drives', async () => {
    const r = rig({ cfg: null });
    r.rp.storeSync({ id: 'dx', start: 1, end: 2, points: [[0, 52, -30, 50, 0, 0], [60, 52.001, -30, 50, 0, 0]] });
    assert.strictEqual(r.rp.deleteUnsent(), 1);
    await wait(50);
    assert.strictEqual(files(r.dir).length, 0);
    assert.strictEqual(r.rp.snapshot().waiting, 0);
    assert.strictEqual(r.rp.snapshot().last, null);
});

test('recording off: no drive; turned off mid-drive: it ends', async () => {
    const r = rig({ cfg: null });
    r.set.record = false;
    await r.step(20, 60, 2000);
    assert.strictEqual(r.rp.snapshot().driving, false);
    r.set.record = true; await r.step(20, 60, 2000);
    assert.strictEqual(r.rp.snapshot().driving, true);
    r.set.record = false; await r.step(2, 60, 2000); await wait(50);
    assert.strictEqual(r.rp.snapshot().driving, false);
    assert.strictEqual(r.rp.snapshot().waiting, 1);
});

test('the 4 hour cap ends a drive; a drive of one point is dropped', async () => {
    const r = rig({ cfg: null });
    r.rp.drive = { start: r.t, points: [[0, 52, -30, 50, 0, 0], [1, 52.0001, -30, 50, 0, 0]], lastSample: r.t, standSince: null, lastSafe: r.t, safeN: 2 };
    r.t += 4 * 3600 * S + S; r.rp.feedCar({ speed: 50, rpm: 2000 }); await r.rp.tick(r.t); await wait(30);
    assert.strictEqual(r.rp.snapshot().driving, false);
    assert.strictEqual(r.rp.snapshot().waiting, 1);
    const q = rig({ cfg: null });
    q.rp.drive = { start: q.t, points: [[0, 52, -30, 50, 0, 0]], lastSample: q.t, standSince: null, lastSafe: q.t, safeN: 1 };
    await q.rp.end(q.t, false);
    assert.strictEqual(q.rp.snapshot().waiting, 0);
});

test('the location never reaches the log, and the post goes only to the config host', async () => {
    const r = rig();
    r.lat = 52.123456; r.lon = -30.654321;
    await r.step(30, 60, 2000); await r.step(3 * 60 + 2, 0, 0); await wait(50); await r.step(1, 0, 0); await wait(30);
    assert.ok(r.logs.length > 0);
    assert.ok(r.logs.every((l) => !/52\.\d|30\.\d|52,|-30/.test(l)), r.logs.join(' | '));
    assert.ok(r.posts.length >= 1 && r.posts.every((p) => p.host === 'home.example' && p.path === '/car/event'));
});

test('distance and top speed (a GPS jump is not counted)', () => {
    const s = summarize([[0, 52, -30, 10, 0, 0], [10, 52.002, -30, 80, 0, 0], [11, 54.5, -30, 20, 0, 0], [21, 54.502, -30, 30, 0, 0]]);
    assert.strictEqual(s.n, 4);
    assert.strictEqual(s.top, 80);
    assert.ok(s.km > 0.43 && s.km < 0.46, String(s.km));
});

test('no g values from the car: the points carry numbers', async () => {
    const r = rig({ cfg: null });
    r.rp.feedCar = ((f) => (d) => f.call(r.rp, { speed: d.speed, rpm: d.rpm }))(r.rp.feedCar);
    await r.step(20, 60, 2000);
    assert.ok(r.rp.drive.points.length > 10 && r.rp.drive.points.every((p) => p.every((x) => typeof x === 'number' && isFinite(x))));
});
test('a drive that could not be stored keeps its safety copy', async () => {
    const r = rig({ cfg: null });
    await r.step(130, 60, 2000); await wait(50);
    const active = path.join(r.dir, 'replay_active.json');
    fs.mkdirSync(r.rp.file(r.rp.idOf(r.rp.drive.start)) + '.tmp');                // the write fails
    await r.step(200, 0, 0); await wait(50);
    assert.strictEqual(files(r.dir).length, 0); assert.ok(fs.existsSync(active));
});
test('a drive the homelab refuses is kept on the disk and does not block the next', async () => {
    const r = rig({ answer: () => Promise.resolve({ status: 400 }) });
    await r.step(70, 60, 2000); await r.step(200, 0, 0); await wait(50); await r.step(40, 0, 0); await wait(50);
    assert.ok(r.posts.length >= 1); assert.strictEqual(r.rp.snapshot().waiting, 0); assert.strictEqual(files(r.dir).length, 1);
});

(async () => {
    let failed = 0;
    for (const [name, fn] of tests) {
        try { await fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e && e.stack || e)); }
    }
    console.log(tests.length - failed + '/' + tests.length + ' passed');
    process.exit(failed ? 1 : 0);
})();
