'use strict';
// exits.js: the exit's number from the phone's words, the car's place and the distance; none when it is not sure. The app's own table (OpenStreetMap).
//   node -r ./tools/node8_shim.js test/eta_exits.test.js
const fs = require('fs'), path = require('path'), { Exits, word, words } = require('../apps/aref_eta/eta/exits.js'), D = path.join(__dirname, '../apps/aref_eta/data/exits/');
let bad = 0; const ok = (c, n, m) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (m !== undefined ? '  (' + m + ')' : '')); if (!c) bad++; };
const J = (x) => JSON.stringify(x);
ok(J(word('WIS-190 East')) === J(word('WI 190 East')) && word('I-94 East').route === 'I94' && word('US-41').route === 'U41' && word('Capitol Drive').name === 'capitol dr' && word('S 27th St').name === 's 27th st', 'signs and the phone\'s words read alike');
ok(words('I-43 North to Green Bay').length === 2 && words('WIS-190 East\nCapitol Dr').length === 2 && words('').length === 0, 'a turn\'s words');
const mk = (L) => new Exits({ data: { json: (n) => (n === '43_-88.json' ? L : []) } }), P0 = { lat: 43.0, lon: -87.95 };
const at = (km, ref, sign) => [Math.round(km / 111.19 * 1e5), 5000, ref, sign];
let X = mk([at(1, '76A', ['WI 190 East', 'Capitol Drive']), at(1.35, '76B', ['WI 190 West', 'Capitol Drive']), at(4, '80', ['Silver Spring Drive'])]);
ok(X.find(P0, 1000, 'WIS-190 East\nCapitol Dr') === '76A' && X.find(P0, 1350, 'WIS-190 West\nCapitol Dr') === '76B', 'A or B by the direction');
ok(X.find(P0, 1150, 'Capitol Dr') === null, 'A or B with nothing to tell them apart: none');
ok(X.find(P0, 1000, 'Silver Spring Dr') === null && X.find(P0, 4000, 'W Silver Spring Dr') === '80', 'the distance has to fit');
ok(X.find(P0, 1000, 'Main St') === null && X.find(P0, 1000, '') === null && X.find(null, 1000, 'Capitol Dr') === null && X.find(P0, NaN, 'Capitol Dr') === null, 'nothing that matches, no place, no distance: none');
// the real table: Capitol Drive from I-43 south of it, and from I-41 / I-41's other numbering
const pack = { json: (n) => { try { return JSON.parse(fs.readFileSync(D + n, 'utf8')); } catch (e) { return []; } } }; X = new Exits({ data: pack });
const files = fs.readdirSync(D); let n = 0, odd = 0; files.forEach((f) => pack.json(f).forEach((e) => { n++; if (!/^\d{1,4}[A-Z]?([-\/][A-Z])?$/.test(e[2]) || !(e[0] >= 0 && e[0] <= 1e5 && e[1] >= 0 && e[1] <= 1e5)) odd++; }));
ok(n > 2000 && odd === 0, 'the table: every number and place well formed', n + ' exits, ' + files.length + ' tiles');
const cap = pack.json('43_-88.json').filter((e) => e[2] === '76A' && e[3].indexOf('WI 190 East') >= 0)[0];
ok(!!cap && X.find({ lat: 43 + cap[0] / 1e5 - 0.0118, lon: -88 + cap[1] / 1e5 }, 1310, 'WIS-190 East\nCapitol Dr') === '76A', 'I-43 north to Capitol Drive: 76A');
console.log(bad ? bad + ' FAILED' : 'all ok'); process.exit(bad ? 1 : 0);
