// Fallboard: MIDI file parser and song model.
// Parses Standard MIDI Files, extracts the piano part(s) and splits them into hands,
// and builds a timeline of notes, bars and beats in seconds.
var Midi = (function () {
  'use strict';

  function parse(buf) {
    var d = new DataView(buf), p = 0;
    function str(n) { var s = ''; for (var i = 0; i < n; i++) s += String.fromCharCode(d.getUint8(p + i)); p += n; return s; }
    function u32() { var v = d.getUint32(p); p += 4; return v; }
    function u16() { var v = d.getUint16(p); p += 2; return v; }
    function vlq() { var v = 0, b; do { b = d.getUint8(p++); v = (v << 7) | (b & 0x7f); } while (b & 0x80); return v; }

    if (str(4) !== 'MThd') throw new Error('Not a MIDI file');
    var hlen = u32(), format = u16(), ntracks = u16(), division = u16();
    p = 8 + hlen;
    if (division & 0x8000) throw new Error('SMPTE time MIDI files are not supported');
    var tracks = [];
    for (var t = 0; t < ntracks && p < d.byteLength - 8; t++) {
      var id = str(4), len = u32(), end = p + len;
      if (id !== 'MTrk') { p = end; t--; continue; }
      var tick = 0, status = 0, ev = [], name = '';
      while (p < end) {
        tick += vlq();
        var b = d.getUint8(p);
        if (b & 0x80) { status = b; p++; } // otherwise running status
        var type = status & 0xf0, ch = status & 0x0f;
        if (status === 0xff) {
          var mt = d.getUint8(p++), ml = vlq(), mp = p;
          if (mt === 0x51) ev.push({ tick: tick, t: 'tempo', us: (d.getUint8(mp) << 16) | (d.getUint8(mp + 1) << 8) | d.getUint8(mp + 2) });
          else if (mt === 0x58) ev.push({ tick: tick, t: 'ts', num: d.getUint8(mp), den: Math.pow(2, d.getUint8(mp + 1)) });
          else if (mt === 0x59) ev.push({ tick: tick, t: 'key', sf: d.getInt8(mp), minor: d.getUint8(mp + 1) });
          else if (mt === 0x03) { var s = ''; for (var i = 0; i < ml; i++) s += String.fromCharCode(d.getUint8(mp + i)); name = s.replace(/[:\x00]+$/, '').trim(); }
          p = mp + ml;
          if (mt === 0x2f) break;
        } else if (status === 0xf0 || status === 0xf7) {
          p += vlq();
        } else if (type === 0x90) {
          var n = d.getUint8(p++), v = d.getUint8(p++);
          ev.push({ tick: tick, t: v ? 'on' : 'off', ch: ch, n: n, v: v });
        } else if (type === 0x80) {
          var n2 = d.getUint8(p++); p++;
          ev.push({ tick: tick, t: 'off', ch: ch, n: n2 });
        } else if (type === 0xb0) {
          var c = d.getUint8(p++), cv = d.getUint8(p++);
          if (c === 64) ev.push({ tick: tick, t: 'pedal', ch: ch, down: cv >= 64 });
        } else if (type === 0xc0) {
          ev.push({ tick: tick, t: 'prog', ch: ch, prog: d.getUint8(p++) });
        } else if (type === 0xd0) { p += 1; }
        else if (type === 0xa0 || type === 0xe0) { p += 2; }
        else { p++; } // corrupt byte: skip
      }
      p = end;
      tracks.push({ name: name, events: ev });
    }
    return { format: format, ppq: division, tracks: tracks };
  }

  var NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B', 'H'];   // Swedish: B is B-flat, H is B natural
  function noteName(n, oct) { return NAMES[n % 12] + (oct ? (Math.floor(n / 12) - 1) : ''); }
  function isBlack(n) { return [1, 3, 6, 8, 10].indexOf(n % 12) >= 0; }

  function instrumentFor(prog, drum) {
    if (drum) return 'drums';
    if (prog < 16) return 'piano';
    if (prog < 24) return 'organ';
    if (prog < 32) return 'guitar';
    if (prog < 40) return 'bass';
    if (prog < 56) return 'strings';
    if (prog < 88) return 'lead';   // brass, reeds, pipes and synth leads
    return 'strings';
  }

  // meta: library entry (optional) with roles, pickup (in quarter notes), bpm, backing
  function build(parsed, meta) {
    meta = meta || {};
    var ppq = parsed.ppq;
    // Tempo map
    var tempos = [], sigs = [], keys = [];
    parsed.tracks.forEach(function (tr) {
      tr.events.forEach(function (e) {
        if (e.t === 'tempo') tempos.push({ tick: e.tick, us: e.us });
        else if (e.t === 'ts') sigs.push({ tick: e.tick, num: e.num, den: e.den });
        else if (e.t === 'key') keys.push(e);
      });
    });
    tempos.sort(function (a, b) { return a.tick - b.tick; });
    if (!tempos.length || tempos[0].tick > 0) tempos.unshift({ tick: 0, us: Math.round(60e6 / (meta.bpm || 120)) });
    if (meta.bpm && tempos.length === 1) tempos[0].us = Math.round(60e6 / meta.bpm);
    var seg = [], sec = 0;
    for (var i = 0; i < tempos.length; i++) {
      if (i > 0) sec += (tempos[i].tick - tempos[i - 1].tick) * tempos[i - 1].us / 1e6 / ppq;
      seg.push({ tick: tempos[i].tick, sec: sec, us: tempos[i].us });
    }
    function t2s(tick) {
      var lo = 0, hi = seg.length - 1;
      while (lo < hi) { var m = (lo + hi + 1) >> 1; if (seg[m].tick <= tick) lo = m; else hi = m - 1; }
      var s = seg[lo];
      return s.sec + (tick - s.tick) * s.us / 1e6 / ppq;
    }

    // Collect notes per (track, channel)
    var partMap = {}, order = [];
    parsed.tracks.forEach(function (tr, ti) {
      var open = {}, prog = {}, pedal = {}, pedalRel = {};
      tr.events.forEach(function (e) {
        if (e.t === 'prog') prog[e.ch] = e.prog;
        if (e.t === 'pedal') {
          (pedalRel[e.ch] = pedalRel[e.ch] || []).push({ tick: e.tick, down: e.down });
        }
        if (e.t !== 'on' && e.t !== 'off') return;
        var key = ti + ':' + e.ch;
        if (!partMap[key]) {
          partMap[key] = { key: key, track: ti, ch: e.ch, name: tr.name, prog: 0, drum: e.ch === 9, notes: [], pedals: null };
          order.push(key);
        }
        var part = partMap[key];
        if (prog[e.ch] !== undefined) { part.prog = prog[e.ch]; part.progSet = true; }
        part.pedals = pedalRel[e.ch] || null;
        var k2 = e.ch * 128 + e.n;
        if (e.t === 'on') {
          if (open[k2]) close(part, open[k2], e.tick);
          open[k2] = { n: e.n, v: e.v, tick: e.tick };
        } else if (open[k2]) { close(part, open[k2], e.tick); open[k2] = null; }
      });
      function close(part, o, tick) {
        part.notes.push({ n: o.n, v: o.v, tick: o.tick, endTick: Math.max(tick, o.tick + 1) });
      }
    });

    var parts = order.map(function (k) { return partMap[k]; }).filter(function (p) { return p.notes.length; });
    parts.forEach(function (p, idx) {
      p.id = idx;
      p.notes.sort(function (a, b) { return a.tick - b.tick || a.n - b.n; });
      // sustain pedal: extend sounding length (not the displayed length)
      var ped = (p.pedals || []).slice().sort(function (a, b) { return a.tick - b.tick; });
      p.notes.forEach(function (nt) {
        nt.start = t2s(nt.tick); nt.end = t2s(nt.endTick); nt.soundEnd = nt.end;
        if (ped.length) {
          var down = false, j;
          for (j = 0; j < ped.length && ped[j].tick <= nt.endTick; j++) down = ped[j].down;
          if (down) { for (; j < ped.length; j++) if (!ped[j].down) { nt.soundEnd = t2s(ped[j].tick); break; } }
        }
        nt.part = p;
      });
      var sum = 0, mn = 127, mx = 0;
      p.notes.forEach(function (nt) { sum += nt.n; mn = Math.min(mn, nt.n); mx = Math.max(mx, nt.n); });
      p.avg = sum / p.notes.length; p.lo = mn; p.hi = mx;
      p.inst = instrumentFor(p.prog, p.drum);
    });

    assignRoles(parts, meta);
    // A single piano part holding both hands: split it at middle C.
    var hands = parts.filter(function (p) { return p.role === 'R' || p.role === 'L'; });
    if (!meta.roles && hands.length === 1 && hands[0].lo < 57 && hands[0].hi > 64) {
      var src = hands[0], right = [], left = [];
      src.notes.forEach(function (nt) { (nt.n >= 60 ? right : left).push(nt); });
      if (right.length && left.length) {
        var lp = { id: parts.length, key: src.key + ':L', track: src.track, ch: src.ch, name: (src.name || 'Piano') + ' (vänster hand)', prog: src.prog, drum: false, notes: left, inst: src.inst, role: 'L' };
        src.notes = right; src.role = 'R'; src.name = (src.name || 'Piano') + ' (höger hand)';
        left.forEach(function (nt) { nt.part = lp; });
        parts.push(lp);
      }
    }
    if (meta.backing) parts.forEach(function (p) { if (p.role === 'L' || p.role === 'B') p.backInst = meta.backing; });
    parts.forEach(function (p) {
      if (!p.backInst) p.backInst = p.inst;
      if (!p.name) p.name = p.drum ? 'Trummor' : (p.role === 'R' ? 'Höger hand' : p.role === 'L' ? 'Vänster hand' : 'Stämma ' + (p.id + 1));
    });

    // Duration
    var lastTick = 0, dur = 0;
    parts.forEach(function (p) { p.notes.forEach(function (nt) { if (nt.endTick > lastTick) lastTick = nt.endTick; if (nt.end > dur) dur = nt.end; }); });

    // Bars and beats
    sigs.sort(function (a, b) { return a.tick - b.tick; });
    var dedup = [];
    sigs.forEach(function (s) { if (dedup.length && dedup[dedup.length - 1].tick === s.tick) dedup[dedup.length - 1] = s; else dedup.push(s); });
    sigs = dedup;
    if (!sigs.length || sigs[0].tick > 0) sigs.unshift({ tick: 0, num: 4, den: 4 });
    function beatInfo(s) {
      var compound = s.den === 8 && s.num % 3 === 0 && s.num > 3;
      var beatTicks = compound ? ppq * 1.5 : ppq * 4 / s.den;
      return { beatTicks: beatTicks, beats: compound ? s.num / 3 : s.num, barTicks: s.num * ppq * 4 / s.den, sub: compound ? 3 : (s.den === 4 || s.den === 2 ? 2 : 1) };
    }
    var pickup = Math.round((meta.pickup || 0) * ppq);
    var bars = [], beats = [];
    // pickup beats (counted back from the first full bar)
    var b0 = beatInfo(sigs[0]);
    if (pickup > 0) {
      bars.push({ tick: 0, t: 0, n: 0 });
      var firstBeats = [];
      for (var bt = pickup - b0.beatTicks; bt > -1; bt -= b0.beatTicks) firstBeats.unshift(bt);
      firstBeats.forEach(function (bt) { beats.push({ tick: bt, t: t2s(bt), accent: false, beat: 0 }); });
    }
    var tick = pickup, num = 1, si = 0;
    while (tick <= lastTick + 1) {
      while (si + 1 < sigs.length && sigs[si + 1].tick <= tick) si++;
      var bi = beatInfo(sigs[si]);
      bars.push({ tick: tick, t: t2s(tick), n: num, num: sigs[si].num, den: sigs[si].den });
      for (var k = 0; k < bi.beats; k++) {
        var tk = tick + k * bi.beatTicks;
        beats.push({ tick: tk, t: t2s(tk), accent: k === 0, beat: k, beats: bi.beats, sub: bi.sub, subT: (t2s(tk + bi.beatTicks) - t2s(tk)) / bi.sub });
      }
      tick += bi.barTicks; num++;
    }
    bars.push({ tick: tick, t: t2s(tick), n: num, end: true });

    var firstTempo = Math.round(60e6 / tempos[0].us);
    var ks = keys[0];
    var keyName = ks ? keySigName(ks.sf, ks.minor) : '';
    return {
      meta: meta, ppq: ppq, parts: parts, bars: bars, beats: beats, duration: dur,
      t2s: t2s, tempo: firstTempo, sig: sigs[0].num + '/' + sigs[0].den, key: keyName
    };
  }

  function keySigName(sf, minor) {
    var maj = ['C♭', 'G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯'];
    var min = ['A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'A♯'];
    var i = sf + 7; if (i < 0 || i > 14) return '';
    return minor ? min[i] + ' minor' : maj[i] + ' major';
  }

  var OTHER = /voice|vocal|voix|chant|canto|stimme|sing|sopr|alto|tenor|bariton|choir|chor|melod|lyric|violin|violon|viola|cello|flute|flöte|oboe|clarinet|horn|trumpet|guitar/i;
  var UPPER = /^(up|upper|treble|right|rh|dessus|oben|primo.*up|piano.*up|pianoup|staffu|one)/i;
  var LOWER = /^(down|lower|bass|left|lh|unten|secondo.*down|piano.*down|pianodown|staffl|two)/i;
  function assignRoles(parts, meta) {
    if (meta.roles) {
      parts.forEach(function (p, i) { p.role = p.drum ? 'B' : (meta.roles[i] || 'B'); });
      return;
    }
    parts.forEach(function (p) { p.role = 'B'; });
    // piano parts: piano programs, and not named like a singer or another instrument
    var pianos = parts.filter(function (p) { return !p.drum && p.prog < 8 && !OTHER.test(p.name); });
    // In band arrangements a track with no instrument set defaults to piano; prefer tracks that really are piano.
    var real = pianos.filter(function (p) { return p.progSet || /piano|klavier|keys|pno/i.test(p.name || ''); });
    if (real.length && real.length < pianos.length && parts.some(function (p) { return p.progSet && !p.drum && p.prog >= 8; })) pianos = real;
    if (!pianos.length) pianos = parts.filter(function (p) { return !p.drum && p.prog < 8; });
    if (!pianos.length) {
      // No piano: learn the melody (or, failing that, the busiest melodic part)
      // (a score whose keyboard staves just use another sound keeps its keyboard part)
      var kb = parts.filter(function (p) { return !p.drum && (p.prog < 24 || UPPER.test(p.name || '') || LOWER.test(p.name || '') || /piano|clav|organ|orgue|orgel|harps|cemb|keys/i.test(p.name || '')); });
      if (kb.length) pianos = kb.filter(function (p) { return !OTHER.test(p.name || ''); });
      if (!pianos.length) {
        var mc = melodyCandidates(parts)[0];
        var mel = parts.filter(function (p) { return !p.drum; }).sort(function (a, b) { return b.notes.length - a.notes.length; });
        if (mc) mc.part.role = 'R'; else if (mel[0]) mel[0].role = 'R';
        return;
      }
    }
    if (pianos.length === 1) { pianos[0].role = 'R'; return; }
    if (pianos.length === 2) {
      pianos.sort(function (a, b) { return b.avg - a.avg; });
      pianos[0].role = 'R'; pianos[1].role = 'L';
      return;
    }
    // Several piano tracks (one per voice or staff): sort them into hands by staff name, else by pitch
    pianos.forEach(function (p) {
      var n = p.name || '';
      p.role = UPPER.test(n) ? 'R' : LOWER.test(n) ? 'L' : (p.avg >= 60 ? 'R' : 'L');
    });
    if (!pianos.some(function (p) { return p.role === 'L'; }) || !pianos.some(function (p) { return p.role === 'R'; })) {
      pianos.sort(function (a, b) { return b.avg - a.avg; });
      pianos.forEach(function (p, i) { p.role = i < pianos.length / 2 ? 'R' : 'L'; });
    }
  }

  // Which part carries the tune? Mostly one note at a time, in the upper register, through most of the piece,
  // with a lead-like instrument or a name such as "melody", "vocal" or "lead".
  function melodyCandidates(parts) {
    var end = 0;
    parts.forEach(function (p) { p.notes.forEach(function (n) { if (n.end > end) end = n.end; }); });
    return parts.filter(function (p) { return !p.drum && p.notes.length >= 16; }).map(function (p) {
      var ns = p.notes, on = {}, poly = 0, sum = 0;
      ns.forEach(function (n) { var k = Math.round(n.start * 40); if (on[k]) poly++; on[k] = 1; sum += n.n; });
      var mono = 1 - poly / ns.length, avg = sum / ns.length, nm = p.name || '', g = p.prog, sc = 0;
      if (/melod|vocal|voice|voz|voix|lead|sing|lyric|tune|sopran|chant|stimme|solo|theme|tema/i.test(nm)) sc += 3;
      if (/bass|drum|perc|pad|chord|accomp|rhythm|harmon|backing|comp$/i.test(nm)) sc -= 3;
      if (g >= 32 && g < 40) sc -= 5;                 // bass
      else if (g >= 52 && g < 55) sc += 2;            // voices
      else if (g >= 56 && g < 88) sc += 2;            // brass, reeds, pipes, synth leads
      else if (g === 40 || g === 41) sc += 1;         // violin, viola
      else if (g >= 88 && g < 104) sc -= 2;           // pads, effects
      else if (g >= 48 && g < 52) sc -= 0.5;          // string ensembles
      else if (g < 8) sc -= 0.5;                      // piano (usually the accompaniment in band files)
      sc += 3 * mono + Math.max(-2, Math.min(1.5, (avg - 60) / 12));
      sc += 1.5 * (ns[ns.length - 1].end - ns[0].start) / (end || 1);
      return { part: p, score: sc, mono: mono, avg: avg };
    }).filter(function (c) { return c.mono >= 0.6 && c.avg >= 52; }).sort(function (a, b) { return b.score - a.score; });
  }
  // The melody part of a built song, if it is a different part from the piano's right hand.
  function findMelody(song) {
    var c = melodyCandidates(song.parts)[0];
    return c ? c.part : null;
  }

  // Does a song really have a piano part? (explicit piano program, or a track named piano/keys)
  function pianoInfo(song) {
    var mel = song.parts.filter(function (p) { return !p.drum && p.notes.length; });
    var band = mel.some(function (p) { return p.progSet && p.prog >= 8; });
    var pno = mel.filter(function (p) { return p.prog < 8 && (p.progSet || !band || /piano|klavier|keys|pno/i.test(p.name || '')) && !OTHER.test(p.name || ''); });
    var n = pno.reduce(function (a, p) { return a + p.notes.length; }, 0);
    var others = mel.filter(function (p) { return pno.indexOf(p) < 0; }).map(function (p) { return p.inst; });
    var drums = song.parts.some(function (p) { return p.drum && p.notes.length; });
    return { piano: n >= 30, notes: n, others: others.length + (drums ? 1 : 0), insts: others.filter(function (v, i, a) { return a.indexOf(v) === i; }).concat(drums ? ['drums'] : []) };
  }

  return { parse: parse, build: build, noteName: noteName, isBlack: isBlack, pianoInfo: pianoInfo, findMelody: findMelody };
})();
