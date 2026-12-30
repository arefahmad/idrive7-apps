'use strict';
/**
 * original.js - the original Cluster Themes (bimmer-lab's, or alexpereap's copy of it) next to this app (Dec 30).
 *
 * Sport Themes can be installed beside it while testing, but two apps must never draw the cluster at once. This finds the
 * original two ways: its folder among the other apps (oap_<uid>, each with source/javascript/kit/app-spec.json naming its id),
 * and whether it runs (a process whose command line or working folder is in that folder), and the renderer's status,
 * which lists its layers on the panel (Original.fromStatus). It also reads its saved settings once, for the first start.
 * Everything takes an fs-like object, so a test runs it on a made-up car.
 */
const path = require('path');

const IDS = ['perea_cluster_themes', 'cluster_themes'];
// its layers in the renderer's status: "layer 19 effect of perea_cluster_themes_2 on panel, content z 0: shown"
const LAYER = /^layer \d+ \w+ of (perea_cluster_themes|cluster_themes)(?:_\d+)? on panel, [^:]*: (\w+)/;
const DATA_FILES = ['slots.json', 'runs.json', 'shift_lead.json'];

class Original {
    /** o: { root: the folder the apps' oap_<uid> folders are in, fs, proc: '/proc' } */
    constructor(o) { this.o = o || {}; this.fs = o.fs || require('fs'); this.proc = o.proc || '/proc'; this.dirs = null; this.statusAt = 0; this.statusUp = false; }

    /** The folders of the original app(s): [{ id, dir }]. Looked up once, then kept (an install happens with a restart). */
    folders() {
        if (this.dirs) return this.dirs;
        const out = [], root = this.o.root;
        try {
            this.fs.readdirSync(root).filter((n) => /^oap_\d+$/.test(n)).forEach((n) => {
                try {
                    const spec = JSON.parse(this.fs.readFileSync(path.join(root, n, 'source', 'javascript', 'kit', 'app-spec.json'), 'utf8'));
                    if (IDS.indexOf(spec.id) >= 0) out.push({ id: spec.id, dir: path.join(root, n) });
                } catch (e) { /* not readable, or another app */ }
            });
        } catch (e) { /* no such folder (a PC) */ }
        return (this.dirs = out);
    }

    /** True while a process of the original app runs: its folder name is in the command line or the working folder. */
    running() {
        const dirs = this.folders();
        if (!dirs.length) return false;
        let pids = [];
        try { pids = this.fs.readdirSync(this.proc).filter((n) => /^\d+$/.test(n)); } catch (e) { return false; }
        const names = dirs.map((d) => new RegExp('/' + path.basename(d.dir) + '(?![0-9])'));
        for (let i = 0; i < pids.length; i++) {
            if (String(pids[i]) === String(process.pid)) continue;
            let cmd = '', cwd = '';
            try { cmd = this.fs.readFileSync(path.join(this.proc, pids[i], 'cmdline'), 'utf8'); } catch (e) { continue; }
            try { cwd = this.fs.readlinkSync(path.join(this.proc, pids[i], 'cwd')); } catch (e) { /* not ours to see */ }
            if (names.some((re) => re.test(cmd) || re.test(cwd + '/'))) return true;
        }
        return false;
    }

    /** The renderer's status text: does it list a layer of the original on the panel that is not hidden? */
    fromStatus(text) {
        let up = false;
        String(text || '').split('\n').forEach((l) => { const m = LAYER.exec(l.trim()); if (m && m[2] !== 'hidden') up = true; });
        this.statusUp = up; this.statusAt = Date.now();
        return up;
    }

    /** The original's saved settings, the first one that can be read: { from, values } or null. */
    savedSettings() {
        const dirs = this.folders();
        for (let i = 0; i < dirs.length; i++) {
            try {
                const v = JSON.parse(this.fs.readFileSync(path.join(dirs[i].dir, 'data', 'settings.json'), 'utf8'));
                if (v && typeof v === 'object' && !Array.isArray(v)) return { from: dirs[i].id, dir: dirs[i].dir, values: v };
            } catch (e) { /* unreadable: the next */ }
        }
        return null;
    }
}

/**
 * Take the original's settings over once: every key this app has, with a value this app accepts (its schema: a bool, one of a
 * choice's options, a number among its steps). Then the original's small data files (slots.json: which readout is where,
 * runs.json: the 0-60 runs, shift_lead.json) where this app has none yet. Done once: marker perea_import.done.json, written
 * only after a successful read, so an unreadable original is tried again at the next start.
 * s: { item(key), set(key, v), get(key) }, dataDir, orig: Original, log. Returns the number of settings taken, or -1 for none.
 */
function importSettings(s, dataDir, orig, log, fsm) {
    fsm = fsm || require('fs');
    const marker = path.join(dataDir, 'perea_import.done.json');
    try { fsm.statSync(marker); return -1; } catch (e) { /* not yet */ }
    const saved = orig.savedSettings();
    if (!saved) return -1;
    const taken = [];
    Object.keys(saved.values).forEach((k) => {
        if (k[0] === '_') return;
        const it = s.item(k), v = saved.values[k];
        if (!it) return;
        const ok = it.type === 'bool' ? typeof v === 'boolean'
            : it.type === 'choice' ? (it.options || []).some((o) => o[0] === v)
                : it.type === 'number' ? typeof v === 'number' && isFinite(v) && (!it.steps || it.steps.indexOf(v) >= 0) : false;
        if (!ok) return;
        if (s.get(k) !== v) s.set(k, v);
        taken.push(k);
    });
    const files = [];
    DATA_FILES.forEach((f) => {
        try {
            const to = path.join(dataDir, f);
            try { fsm.statSync(to); return; } catch (e) { /* none here: copy */ }
            const txt = fsm.readFileSync(path.join(saved.dir, 'data', f), 'utf8');
            if (!txt.trim()) return;
            JSON.parse(txt);
            fsm.writeFileSync(to, txt); files.push(f);
        } catch (e) { /* none, or not readable */ }
    });
    try { fsm.writeFileSync(marker, JSON.stringify({ from: saved.from, at: new Date().toISOString(), settings: taken.length, files: files })); } catch (e) { log.warn('import: ' + e.message); }
    log.info('first start: took over ' + taken.length + ' settings' + (files.length ? ' and ' + files.join(', ') : '') + ' from ' + saved.from);
    return taken.length;
}

module.exports = { Original, importSettings, IDS };
