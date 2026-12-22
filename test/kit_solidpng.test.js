// The one-colour PNG (canvas.js solidPng) decodes to that colour; premultiplying in whole numbers is x * a / 255 rounded
const path = require('path'), zlib = require('zlib'), C = require(path.join(__dirname, '..', 'kit/runtime/canvas.js'));
let bad = 0; const ok = (c, n) => { console.log((c ? 'ok   ' : 'FAIL ') + n); if (!c) bad++; };
C.solidPng(160, 52, '#3a1b7c').then((png) => {
    const at = png.indexOf('IDAT'), n = png.readUInt32BE(at - 4), raw = zlib.inflateSync(png.slice(at + 4, at + 4 + n)), st = 160 * 4 + 1; let row = Buffer.alloc(160 * 4), right = raw.length === st * 52;
    for (let y = 0; y < 52; y++) { const f = raw[y * st]; for (let x = 0; x < 640; x++) row[x] = f === 2 ? (row[x] + raw[y * st + 1 + x]) & 255 : raw[y * st + 1 + x]; for (let x = 0; x < 160; x++) if (row.readUInt32BE(x * 4) !== 0x3a1b7cff) right = false; }
    ok(right, 'every pixel the colour asked for (' + png.length + ' bytes)');
    let same = true; for (let x = 0; x < 256; x++) for (let a = 0; a < 256; a++) { const v = x * a + 128; if ((v + (v >> 8) >> 8) !== Math.round(x * a / 255)) same = false; } ok(same, 'premultiply: whole numbers, the same result');
    process.exit(bad ? 1 : 0);
});
