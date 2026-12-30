'use strict';
/**
 * The app's data folder hud/ (fonts, built-in layouts). The kit's build packs apps/aref_themes/data/hud into
 * hud.pack next to this file; kit/pack.js reads the pack, or the plain folder when there is none. Run from the source
 * tree (a PC, the tests) the folder is data/hud, one up from engine/ (Dec 30). json(rel) returns {} for a missing file.
 */
const fs = require('fs');
const path = require('path');

const dir = fs.existsSync(path.join(__dirname, 'hud.pack')) || fs.existsSync(path.join(__dirname, 'hud')) ? path.join(__dirname, 'hud') : path.join(__dirname, '..', 'data', 'hud');
module.exports = require('./kit/pack').open(dir);
