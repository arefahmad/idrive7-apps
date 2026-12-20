// Car Lyrics: its own lyrics files under a budget (Dec 20: the head unit's disk quota, error -122).
// OwnFiles keeps a list (no folder scans while running), trims oldest first, never the playing song's file or a
// file the homelab now owns, retries a write once on the quota error, and finds older own files once in the background.
const fs = require('fs'), os = require('os'), path = require('path');
const { OwnFiles, quotaError } = require(path.join(__dirname, '..', 'apps', 'aref_carlyrics', 'stage', 'ownfiles.js'));
const ME = process.getuid(), OTHER = 12201;
const quiet = { info() {}, warn() {} };
let fails = 0;
const check = (ok, name, detail) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (detail ? '  (' + detail + ')' : '')); if (!ok) fails++; };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ownlyr-'));
const body = (k) => JSON.stringify({ n: k, pad: 'x'.repeat(50 * 1024) });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
    // 1. over budget: the oldest go, the newest stay, the playing song's file stays even though it's the oldest
    {
        const d = tmp(), O = new OwnFiles(d, quiet, { budget: 1e6, keep: () => ['s00.json'] });
        for (let k = 0; k < 30; k++) { O._trimAt = Date.now(); O.write(path.join(d, 's' + String(k).padStart(2, '0') + '.json'), body(k)); }
        O._trimAt = 0; O.trim(); await wait(150);
        const left = fs.readdirSync(d).filter((n) => /^s\d+\.json$/.test(n)).sort();
        const bytes = left.reduce((a, n) => a + fs.statSync(path.join(d, n)).size, 0);
        check(bytes <= 1e6 + 52 * 1024, 'over the budget: trimmed to about 1 MB', Math.round(bytes / 1024) + ' KB in ' + left.length + ' files');
        check(left.includes('s29.json') && !left.includes('s01.json'), 'the newest kept, the oldest gone', left[0] + ' .. ' + left[left.length - 1]);
        check(left.includes('s00.json'), 'the playing song\'s file never removed (the oldest of all)');
        const listed = JSON.parse(fs.readFileSync(path.join(d, '.own.json'), 'utf8')).files.map((x) => x.n).sort();
        check(JSON.stringify(listed) === JSON.stringify(left), 'the list matches the folder', listed.length + ' listed');
    }
    // 2. the homelab pushed a newer copy over one of ours: another owner now, left alone
    {
        const d = tmp(), O = new OwnFiles(d, quiet, { budget: 120 * 1024 });
        for (let k = 0; k < 5; k++) { O._trimAt = Date.now(); O.write(path.join(d, 'h' + k + '.json'), body(k)); }
        fs.chownSync(path.join(d, 'h0.json'), OTHER, OTHER);
        O._trimAt = 0; O.trim(); await wait(150);
        check(fs.existsSync(path.join(d, 'h0.json')), 'a file the homelab now owns is never deleted', 'h0 kept');
        check(!fs.existsSync(path.join(d, 'h1.json')), '... ours past the budget still are', 'h1 gone');
    }
    // 3. a write that hits the quota: trims now and tries once more
    {
        const d = tmp(), O = new OwnFiles(d, quiet, { budget: 5e6 });
        for (let k = 0; k < 10; k++) { O._trimAt = Date.now(); O.write(path.join(d, 'q' + k + '.json'), body(k)); }
        const real = fs.writeFileSync; let hits = 0;
        fs.writeFileSync = function (f, ...a) { if (/q99\.json\.tmp$/.test(String(f)) && hits++ === 0) { const e = new Error('Unknown system error -122'); e.errno = -122; throw e; } return real.call(this, f, ...a); };
        let ok = true;
        try { O.write(path.join(d, 'q99.json'), body(99)); } catch (e) { ok = false; }
        fs.writeFileSync = real;
        check(ok && fs.existsSync(path.join(d, 'q99.json')), 'a -122 write: trimmed and written on the second try', hits + ' tries');
        check(!fs.existsSync(path.join(d, 'q0.json')), '... by letting go of our oldest');
        check(quotaError({ code: 'EDQUOT' }) && quotaError({ message: 'Unknown system error -122' }) && !quotaError({ code: 'ENOENT' }), 'the quota error recognised (EDQUOT, -122), others not');
    }
    // 4. once: our older files found in the background (the homelab's skipped), then trimmed
    {
        const d = tmp();
        for (let k = 0; k < 40; k++) {
            const f = path.join(d, 'o' + String(k).padStart(2, '0') + '.json');
            fs.writeFileSync(f, body(k)); fs.utimesSync(f, 1e9 + k, 1e9 + k);
            if (k % 2) fs.chownSync(f, OTHER, OTHER);           // half the homelab's
        }
        const O = new OwnFiles(d, quiet, { budget: 300 * 1024 });
        const r = await new Promise((res) => O.scanOnce((n, b) => res({ n, b })));
        await wait(200);
        const mine = fs.readdirSync(d).filter((n) => /^o\d+\.json$/.test(n) && fs.statSync(path.join(d, n)).uid === ME);
        const theirs = fs.readdirSync(d).filter((n) => /^o\d+\.json$/.test(n) && fs.statSync(path.join(d, n)).uid === OTHER);
        check(r.n === 20, 'the scan found only our own older files', r.n + ' of 40');
        check(theirs.length === 20, 'the homelab\'s files all still there', theirs.length);
        check(mine.length <= 6 && mine.includes('o38.json') && !mine.includes('o00.json'), 'ours trimmed oldest first to the budget', mine.length + ' left');
        const again = await new Promise((res) => O.scanOnce((n) => res(n)));
        check(again === 0, 'the scan runs only once');
    }
    // 5. the Lyrics store writes through the list when it has one
    {
        const d = tmp();
        const L = require(path.join(__dirname, '..', 'apps', 'aref_carlyrics', 'stage', 'lyrics.js'));
        const lib = new L.Lyrics(() => Promise.reject(new Error('offline')), quiet, 'test', d);
        const O = new OwnFiles(d, quiet, {}); lib.own = O;
        lib._keep({ title: 'Night Drive', artist: 'Sample Artist' }, { trackName: 'Night Drive', artistName: 'Sample Artist', syncedLyrics: '[00:01.00] hi' });
        check(O.list().length === 1 && fs.existsSync(path.join(d, O.list()[0].n)), 'Lyrics._keep goes through the list', O.list()[0] && O.list()[0].n);
    }
    if (fails) { console.log(fails + ' failed'); process.exit(1); } else console.log('all passed');
})().catch((e) => { console.error(e.stack || e); process.exit(1); });
