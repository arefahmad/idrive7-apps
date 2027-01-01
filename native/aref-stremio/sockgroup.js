'use strict';
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * sockgroup.js - the control socket for the app Stremio only. aref-stremio's copy of amn-iptv's sockgroup.js
 * (M850i-amn/idrive7-apps, from aurelmarius/bmw-apps; GPL-3.0-or-later), with this app's name.
 *
 * Every OAP app process is in the group tm_oap_app, so a socket in that group is open to every app on the head
 * unit (found by Vizualyse/idrive-apps, knowledge/head-unit.md). Each app also runs as its own uid, whose primary
 * group is that uid and owns its folder /var/opt/public/oap/oap_<uid>: the socket gets that group (0660), found by
 * the app's package name. While the app is not installed it is root's alone (0600).
 *
 *   node sockgroup.js [socket]   the socket unit's ExecStartPost (and the service at each start)
 */
const fs = require('fs');
const path = require('path');

const APP = 'aref_stremio';
const SOCK = '/run/aref-stremio.sock';

/** the gid of app `name`'s folder, or null while it is not installed */
function appGid(name, oapDir) {
    const dir = oapDir || process.env.STR_OAP_DIR || '/var/opt/public/oap';
    let dirs = [];
    try { dirs = fs.readdirSync(dir).filter((d) => /^oap_\d+$/.test(d)); } catch (e) { return null; }
    // (a reinstall can leave the old folder behind, with another uid: the newest one is the app)
    let best = null, at = 0;
    for (let i = 0; i < dirs.length; i++) {
        try {
            const f = path.join(dir, dirs[i], 'source', 'package.json'), pkg = JSON.parse(fs.readFileSync(f, 'utf8')), t = fs.statSync(f).ctime.getTime();
            if (pkg && pkg.name === name && t >= at) { at = t; best = fs.statSync(path.join(dir, dirs[i])).gid; }
        } catch (e) { /* not an app, or not readable */ }
    }
    return best;
}
/** the group every app is in: the socket's until the app itself is installed (the Store installs this service first; nobody is signed in then) */
function allApps(file) { try { const m = /^tm_oap_app:[^:]*:(\d+):/m.exec(fs.readFileSync(file || '/etc/group', 'utf8')); return m ? Number(m[1]) : null; } catch (e) { return null; } }

/** gives the socket its group and mode; returns the gid, or null (the app is not installed) */
function apply(sockPath, oapDir) {
    const gid = appGid(APP, oapDir);
    if (gid === null || gid === 0) {
        const all = oapDir ? null : allApps();
        fs.chownSync(sockPath, 0, all || 0); fs.chmodSync(sockPath, all ? 0o660 : 0o600);
        return null;
    }
    fs.chownSync(sockPath, 0, gid);
    fs.chmodSync(sockPath, 0o660);
    return gid;
}

if (require.main === module) {
    // never fails: a failing ExecStartPost would fail the socket unit
    try {
        const g = apply(process.argv[2] || SOCK);
        console.log('aref-stremio socket: ' + (g === null ? 'open to apps until Stremio is installed' : 'group ' + g));
    } catch (e) { console.log('aref-stremio socket: ' + e.message); }
    process.exit(0);
}

module.exports = { appGid, apply, APP, SOCK };
