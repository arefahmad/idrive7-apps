'use strict';
/**
 * Sport Themes next to the original Cluster Themes (Dec 30): it finds the original (its folder, its process, its layers in the
 * renderer's status), takes its saved settings over once, and stays off while the original runs. And every shader the engine
 * draws with carries the fade the soft switch animates.
 * Run: node -r ./tools/node8_shim.js test/themes_original.test.js
 */
const fs = require('fs'), os = require('os'), path = require('path'), Module = require('module');
const R = path.join(__dirname, '..'), ENG = path.join(R, 'apps/aref_themes/engine');
const orig = Module._resolveFilename;
Module._resolveFilename = function (req, parent, ...a) {
    if (/^\.\/kit\//.test(req) && parent && parent.filename.indexOf(ENG) === 0) req = path.join(R, 'kit/runtime', req.slice(6));
    return orig.call(this, req, parent, ...a);
};
const { Original, importSettings } = require(path.join(ENG, 'original.js'));
const spec = JSON.parse(fs.readFileSync(path.join(R, 'apps/aref_themes/app.json'), 'utf8'));
let failed = 0;
const ok = (c, name, more) => { console.log((c ? 'ok   ' : 'FAIL ') + name + (more ? '  (' + more + ')' : '')); if (!c) failed++; };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'orig-'));
const put = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof t === 'string' ? t : JSON.stringify(t)); };
const log = { info() {}, warn() {}, error() {} };

// a made-up head unit: the apps' folders, a /proc, the original with the owner's real settings
const root = tmp(), proc = tmp();
put(path.join(root, 'oap_12374/source/javascript/kit/app-spec.json'), { id: 'perea_cluster_themes', version: '0.19.9' });
put(path.join(root, 'oap_12278/source/javascript/kit/app-spec.json'), { id: 'aref_hub', version: '0.1.67' });
put(path.join(root, 'oap_12400/source/javascript/kit/app-spec.json'), { id: 'aref_themes', version: '0.1.0' });
const real = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/perea_settings.json'), 'utf8'));
put(path.join(root, 'oap_12374/data/settings.json'), real);
put(path.join(root, 'oap_12374/data/slots.json'), { rally: { 1: 'oil' } });
const O = new Original({ root: root, proc: proc });
ok(O.folders().length === 1 && O.folders()[0].id === 'perea_cluster_themes', 'finds the original among the other apps and not itself or the hub');

// processes
put(path.join(proc, '101/cmdline'), 'node\0/mgu/apps/oap_12278/source/javascript/app.js');
put(path.join(proc, '102/cmdline'), 'node\0/mgu/apps/oap_123745/source/javascript/app.js');
ok(O.running() === false, 'no process of the original: not running (another app, and a uid that only starts the same way, do not count)');
put(path.join(proc, '103/cmdline'), 'node\0/mgu/apps/oap_12374/source/javascript/app.js');
ok(O.running() === true, 'a process whose command line is in its folder: running');

// the renderer's status
const status = (st) => 'target panel: slot 0x203 shown\nlayer 3 image of aref_eta on panel, content z 20: hidden\nlayer 19 effect of perea_cluster_themes on panel, content z 0: ' + st + '\nlayer 25 image of perea_cluster_themes_2 on panel, content z 5: ' + st + '\n  1 writes, 10 KB, 0 failed\n';
ok(O.fromStatus(status('shown')) === true, 'its layers shown on the panel in the status: drawing');
ok(O.fromStatus(status('hidden')) === false, 'all hidden: not drawing');
ok(O.fromStatus('layer 4 image of aref_themes on panel, content z 120: shown\n') === false, 'our own layers are not the original');
ok(O.fromStatus('layer 17 video of waze-on-cluster on hud, content z 0: shown\n') === false, 'nor the map');
ok(O.fromStatus('layer 5 effect of cluster_themes_3 on panel, content z 2: shown\n') === true, "bimmer-lab's own id counts too");

// the first start: settings taken over once
const store = {}, s = { item: (k) => spec.settings.find((x) => x.key === k), get: (k) => store[k], set: (k, v) => { store[k] = v; } };
const dd = tmp();
const n = importSettings(s, dd, O, log);
ok(n > 20, 'his settings come over', n + ' of ' + Object.keys(real).length);
ok(store.inSport === 'rally' && store.byMode === true && store.units === 'us' && store.timeZone === 10002 && store.redline === 6500 && store.badge === 'M440i', 'the ones he changed are his: Rally in Sport, units, time zone, redline, badge', JSON.stringify([store.inSport, store.units, store.timeZone, store.redline, store.badge]));
ok(store.autoStart === undefined && store.mapInTheme === true && store.keepStrip === false, 'a key this app dropped (autoStart) is left out, the others kept');
ok(fs.existsSync(path.join(dd, 'slots.json')) && JSON.parse(fs.readFileSync(path.join(dd, 'slots.json'), 'utf8')).rally[1] === 'oil', 'his readout slots come over too');
ok(importSettings(s, dd, O, log) === -1, 'and only once');
// a value this app does not take is left
const s2 = { item: s.item, get: () => undefined, set: (k, v) => { store2[k] = v; } }, store2 = {}, dd2 = tmp();
put(path.join(root, 'oap_12374/data/settings.json'), { inSport: 'nonesuch', redline: 6501, units: 'us', byMode: 'yes' });
const O2 = new Original({ root: root, proc: proc });
importSettings(s2, dd2, O2, log);
ok(JSON.stringify(store2) === '{"units":"us"}', 'values the schema does not allow are skipped', JSON.stringify(store2));
// an original that cannot be read: nothing taken, nothing marked, tried again next start
const dd3 = tmp(), O3 = new Original({ root: tmp(), proc: proc });
ok(importSettings(s, dd3, O3, log) === -1 && !fs.existsSync(path.join(dd3, 'perea_import.done.json')), 'no original, or not readable: nothing taken and no mark, so the next start tries again');

// every effect shader carries the fade, and exactly one main
const HUD = fs.readFileSync(path.join(ENG, 'hud.js'), 'utf8');
const fadeSrc = /function fadeFs\(fs\) \{[\s\S]*?\n\}/.exec(HUD)[0];
const fadeFs = new Function(fadeSrc + '; return fadeFs;')();
const shaders = require(path.join(ENG, 'shaders.js')), cal = require(path.join(ENG, 'calibration.js'));
const all = Object.keys(shaders).filter((k) => typeof shaders[k] === 'string').map((k) => [k, shaders[k]]).concat([['swatch', cal.SWATCH]]);
const bad = all.filter((x) => (x[1].match(/void\s+main\s*\(/g) || []).length !== 1 || !/u_fade/.test(fadeFs(x[1])) || !/void tc_main\(\)/.test(fadeFs(x[1])) || /gl_FragColor\.a \*= u_fade/.test(fadeFs(x[1])) === false);
ok(all.length >= 15 && bad.length === 0, 'each of the ' + all.length + ' shaders has one main() and takes the fade', bad.map((x) => x[0]).join(', '));
ok(fadeFs('precision mediump float;\nvoid main() { gl_FragColor = vec4(1.0); }').indexOf('void tc_main() { gl_FragColor') > 0, 'its own main is the one that was renamed');
// every widget type a layout uses is an image or one of those shaders
const IMG = /const IMAGE_TYPES = (\{[^}]*\})/.exec(HUD);
const types = new Set(); fs.readdirSync(path.join(R, 'apps/aref_themes/data/hud/layouts')).forEach((f) => JSON.parse(fs.readFileSync(path.join(R, 'apps/aref_themes/data/hud/layouts', f), 'utf8')).widgets.forEach((w) => types.add(w.type)));
const imageTypes = new Function('return ' + IMG[1])();
const loose = Array.from(types).filter((t) => !imageTypes[t] && typeof shaders[t] !== 'string' && t !== 'swatch');
ok(loose.length === 0, 'every effect widget a layout uses has a shader that takes the fade', loose.join(', '));

console.log(failed ? '\n' + failed + ' failed' : '\nthemes_original: ok');
process.exit(failed ? 1 : 0);
