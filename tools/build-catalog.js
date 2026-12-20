// Builds the searchable catalogue: songs/catalog.json (index) and songs/catalog/<id>.json (MIDI bytes, base64).
// Input: a folder of compiled Mutopia MIDI files (one subfolder per Mutopia piece id) and the scanned
// header metadata (JSON array of {id, title, comp, composer, opus, inst, style, license, date, maint}).
// Usage: node tools/build-catalog.js <midi-folder> <metadata.json> <output songs folder>
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const [midiDir, metaFile, outDir] = process.argv.slice(2);
const ctx = {}; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/midi.js'), 'utf8') + ';this.Midi=Midi', ctx);
const Midi = ctx.Midi;

const meta = {}, allMeta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
allMeta.forEach(m => { meta[m.id] = m; });
fs.mkdirSync(path.join(outDir, 'catalog'), { recursive: true });

// One display name per Mutopia composer code: the most common full spelling across its pieces.
const NAMES = { BachJS: 'J. S. Bach', MozartWA: 'W. A. Mozart', BeethovenLv: 'Ludwig van Beethoven', SchubertF: 'Franz Schubert', ChopinFF: 'Frédéric Chopin', SchumannR: 'Robert Schumann', CzernyC: 'Carl Czerny', HandelGF: 'G. F. Handel', DiabelliA: 'Anton Diabelli', BurgmullerJFF: 'Friedrich Burgmüller', JoplinS: 'Scott Joplin', SatieE: 'Erik Satie', GriegE: 'Edvard Grieg', BrahmsJ: 'Johannes Brahms', ScarlattiD: 'Domenico Scarlatti', HaydnFJ: 'Joseph Haydn', ClementiM: 'Muzio Clementi', MendelssohnF: 'Felix Mendelssohn', 'Mendelssohn-BartholdyF': 'Felix Mendelssohn', LisztF: 'Franz Liszt', DebussyC: 'Claude Debussy', TchaikovskyPI: 'Pyotr Tchaikovsky', SousaJP: 'John Philip Sousa', VerdiG: 'Giuseppe Verdi', MussorgskyM: 'Modest Mussorgsky', StanchinskyAV: 'Alexei Stanchinsky', 'Rimsky-KorsakovN': 'Nikolai Rimsky-Korsakov', RachmaninoffS: 'Sergei Rachmaninoff', Traditional: 'Traditional', Anonymous: 'Anonymous' };
const byCode = {};
function fullName(c) { return c && /\s/.test(c) && !/\b[A-Z]\.?(\s|$)/.test(c.replace(/\b(van|von|de|da|di|du|le|la)\b/g, '')) && c.length < 40; }
function canonical(all) {
  const counts = {};
  all.forEach(m => { const c = clean(m.comp); if (fullName(c)) { const k = m.composer; counts[k] = counts[k] || {}; counts[k][c] = (counts[k][c] || 0) + 1; } });
  Object.keys(counts).forEach(k => { byCode[k] = Object.entries(counts[k]).sort((a, b) => b[1] - a[1])[0][0]; });
}
function clean(c) { return (c || '').replace(/\([^)]*\)/g, '').replace(/^\s*(by|von|par)\s+/i, '').replace(/[,;]\s*$/, '').replace(/\s+/g, ' ').trim(); }
function tidy(c) {
  c = c.replace(/^([^,]+),\s*(.+)$/, '$2 $1');                 // "Martini, Giovanni" → "Giovanni Martini"
  c = c.replace(/^(\S+)\s+((?:[A-Z]\.\s*)+)$/, '$2 $1');      // "Morley T." → "T. Morley"
  c = c.replace(/\b([A-ZÀ-Ý])([A-ZÀ-Ý]{2,})\b/g, (x, a, b) => a + b.toLowerCase()); // "MINKUS" → "Minkus"
  return c.replace(/\s+/g, ' ').trim();
}
function composerName(m) { return tidy(composerName0(m)); }
function composerName0(m) {
  if (NAMES[m.composer]) return NAMES[m.composer];
  if (byCode[m.composer]) return byCode[m.composer];
  let c = (m.comp || '').replace(/\([^)]*\)/g, '').replace(/^\s*(by|von|par)\s+/i, '').replace(/[,;]\s*$/, '').trim();
  if (!c || c.length > 40) c = (m.composer || '').replace(/([a-z])([A-Z])/, '$1 $2').replace(/([A-Z])(?=[A-Z])/g, '$1. ').replace(/ ([A-Z])$/, ' $1.');
  return c || 'Unknown';
}
function license(l) {
  if (/^CC0/i.test(l) || /public ?domain/i.test(l)) return 'CC0';
  const m = l.match(/CC-(BY(?:-SA)?)-([\d.]+)/i);
  return m ? 'CC ' + m[1].toUpperCase() + ' ' + m[2] : l;
}
function other(inst) {
  // the non-keyboard instruments in the piece, e.g. "Voice", "Violin"
  return inst.split(/,|\band\b|&|\bet\b|\bund\b/i).map(s => s.trim()).filter(s => s && !/piano|harpsichord|clavichord|organ|keyboard|duet|solo/i.test(s)).join(', ');
}

canonical(allMeta);
const out = []; let skipped = 0;
for (const id of fs.readdirSync(midiDir).sort((a, b) => a - b)) {
  const m = meta[id]; if (!m) continue;
  const files = fs.readdirSync(path.join(midiDir, id)).filter(f => /\.midi?$/.test(f))
    .sort((a, b) => (a.match(/-(\d+)\.midi?$/) ? +a.match(/-(\d+)\.midi?$/)[1] : 0) - (b.match(/-(\d+)\.midi?$/) ? +b.match(/-(\d+)\.midi?$/)[1] : 0));
  files.forEach((f, k) => {
    const buf = fs.readFileSync(path.join(midiDir, id, f));
    let s;
    try { s = Midi.build(Midi.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length)), {}); } catch (e) { skipped++; return; }
    let nR = 0, nL = 0;
    s.parts.forEach(p => { if (p.role === 'R') nR += p.notes.length; if (p.role === 'L') nL += p.notes.length; });
    if (s.duration < 8 || nR + nL < 20) { skipped++; return; }
    // difficulty: notes per second for both hands, plus chord density
    const onsets = {}; s.parts.forEach(p => { if (p.role === 'R' || p.role === 'L') p.notes.forEach(n => { const t = Math.round(n.start * 50); onsets[t] = (onsets[t] || 0) + 1; }); });
    const nps = (nR + nL) / s.duration, chord = (nR + nL) / Object.keys(onsets).length;
    const score = nps + (chord - 1) * 1.5;
    // calibrated on the built-in pieces: Minuet in G 5.7, Für Elise 7.5, Mozart K. 545 10.2
    const level = score < 6 ? 1 : score < 9.5 ? 2 : 3;
    const key = files.length > 1 ? id + '-' + (k + 1) : id;
    fs.writeFileSync(path.join(outDir, 'catalog', key + '.json'), JSON.stringify({ format: 'midi-base64', source: 'Mutopia Project piece ' + id, data: buf.toString('base64') }));
    const sub = [m.opus, files.length > 1 ? 'Part ' + (k + 1) + ' of ' + files.length : ''].filter(Boolean).join(' · ');
    out.push({
      id: 'm' + key, title: m.title.replace(/\s+/g, ' ').trim(), sub, composer: composerName(m), level, cat: 'catalog',
      file: 'catalog/' + key + '.mid', dur: Math.round(s.duration), sig: s.sig, key: s.key, bars: s.bars.length - 1,
      notes: nR + nL, with: other(m.inst || ''), style: m.style || '', year: m.date || '',
      credit: 'Typeset by ' + (m.maint || 'a volunteer') + ', Mutopia Project', license: license(m.license || ''),
      url: 'https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=' + id
    });
  });
}
out.sort((a, b) => a.composer.localeCompare(b.composer) || a.title.localeCompare(b.title));
fs.writeFileSync(path.join(outDir, 'catalog.json'), '[\n' + out.map(e => JSON.stringify(e)).join(',\n') + '\n]\n');
const lv = [0, 0, 0, 0]; out.forEach(e => lv[e.level]++);
console.log('entries', out.length, 'skipped', skipped, 'levels', lv.slice(1).join('/'), 'with other instruments', out.filter(e => e.with).length);
