// Fallboard: listens to a real piano through the microphone.
// Rather than guessing any pitch, it checks each new sound (onset) against the notes the
// lesson expects right now: energy at the note's harmonics, compared with the neighbouring
// semitones, the octave above/below, and the spectrum just before the onset.
var Listen = (function () {
  'use strict';
  var ctx = null, stream = null, src = null, an = null, on = false;
  var db, td, binHz, maxBin, hist = [], rmsHist = [], fluxHist = [];
  var lastOnset = -9, onsetUntil = -9, ref = null, recent = {}, streak = {};
  var level = 0, sens = 0.5;

  function session(type) { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch (e) { } }
  function start(c) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      var e0 = new Error('nomedia'); e0.name = 'NoMediaDevices'; return Promise.reject(e0);
    }
    // iOS: the audio session must allow recording before the microphone is asked for,
    // otherwise Safari can refuse to start it while the app's sound is set to playback only.
    session('play-and-record');
    var raw = { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } };
    return navigator.mediaDevices.getUserMedia(raw).catch(function (e) {
      if (e.name === 'NotAllowedError' || e.name === 'SecurityError') throw e;
      return navigator.mediaDevices.getUserMedia({ audio: true }); // some devices reject the raw-audio options
    }).then(function (s) {
      stream = s;
      if (c.state !== 'running') c.resume();
      try { ctx = c; src = ctx.createMediaStreamSource(s); }
      catch (e) {
        // e.g. the microphone runs at another sample rate than the app's audio: analyse it in its own context
        var AC = window.AudioContext || window.webkitAudioContext;
        ctx = new AC(); ctx.resume(); src = ctx.createMediaStreamSource(s);
      }
      an = ctx.createAnalyser(); an.fftSize = 8192; an.smoothingTimeConstant = 0;
      src.connect(an); // analysis only: never routed to the speakers
      binHz = ctx.sampleRate / an.fftSize;
      maxBin = Math.min(an.frequencyBinCount, Math.ceil(5500 / binHz));
      db = new Float32Array(an.frequencyBinCount); td = new Float32Array(an.fftSize);
      hist = []; rmsHist = []; fluxHist = []; recent = {}; streak = {}; on = true;
    }).catch(function (e) {
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      stream = null; session('playback');
      throw e;
    });
  }
  function stop() {
    on = false;
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    if (src) src.disconnect();
    stream = src = an = null; level = 0;
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { }
  }

  function peak(lin, f) {
    var b = f / binHz, w = Math.max(1, b * 0.025), lo = Math.max(0, Math.floor(b - w)), hi = Math.min(lin.length - 1, Math.ceil(b + w)), m = 0;
    for (var i = lo; i <= hi; i++) if (lin[i] > m) m = lin[i];
    return m;
  }
  function sal(lin, n) {
    var f0 = 440 * Math.pow(2, (n - 69) / 12), s = 0, odd = 0;
    for (var h = 1; h <= 8; h++) {
      var f = f0 * h; if (f > 5200) break;
      var p = peak(lin, f) / Math.sqrt(h);
      s += p; if (h % 2) odd += p;
    }
    return { s: s, odd: odd, f0: f0 };
  }

  // candidates: array of MIDI notes expected now. Returns the notes heard as newly played.
  function frame(now, candidates) {
    if (!on) return [];
    an.getFloatFrequencyData(db);
    an.getFloatTimeDomainData(td);
    var lin = new Float32Array(maxBin);
    for (var i = 0; i < maxBin; i++) lin[i] = Math.pow(10, db[i] / 20);
    var r = 0; for (var j = td.length - 1024; j < td.length; j++) r += td[j] * td[j];
    r = Math.sqrt(r / 1024);
    level = Math.max(r, level * 0.9);

    // spectral flux against ~50 ms ago, in dB, 60 Hz to 4 kHz
    var prev = hist.length >= 3 ? hist[hist.length - 3] : null, flux = 0;
    var b0 = Math.floor(60 / binHz), b1 = Math.min(maxBin, Math.floor(4000 / binHz));
    if (prev) { for (var k = b0; k < b1; k++) { var d = 20 * Math.log10((lin[k] + 1e-9) / (prev[k] + 1e-9)); if (d > 0) flux += d; } flux /= (b1 - b0); }
    hist.push(lin); if (hist.length > 14) hist.shift();
    rmsHist.push(r); if (rmsHist.length > 12) rmsHist.shift();
    fluxHist.push(flux); if (fluxHist.length > 60) fluxHist.shift();

    var gate = 0.004 * Math.pow(4, 0.5 - sens);
    var minPrev = Math.min.apply(null, rmsHist.slice(0, Math.max(1, rmsHist.length - 3)));
    var fm = 0; fluxHist.forEach(function (x) { fm += x; }); fm /= fluxHist.length;
    var jump = r > gate && r > minPrev * 1.6;
    var fluxOn = r > gate && flux > Math.max(3, fm * 2.2);
    if ((jump || fluxOn) && now - lastOnset > 0.09) {
      // a chord can trigger two onsets while the window fills: keep the reference from before the first
      if (now - lastOnset > 0.3) ref = hist.length >= 3 ? hist[hist.length - 3] : null;
      lastOnset = now; onsetUntil = now + 0.5;
    }
    if (!candidates.length) { streak = {}; return []; }
    var inOnset = now <= onsetUntil && now - lastOnset >= 0.04; // after the hammer's broadband attack

    // noise floor: median of the band
    var band = Array.prototype.slice.call(lin, b0, b1).sort(function (a, b) { return a - b; });
    var noise = band[band.length >> 1] + 1e-9;
    var thr = 25 * Math.pow(4, 0.5 - sens);
    var out = [], cset = {};
    candidates.forEach(function (n) { cset[n] = 1; });
    // notes heard in the last second still ring: count them as part of the chord
    Object.keys(recent).forEach(function (n) { if (now - recent[n] < 1.2) cset[n] = 1; else delete recent[n]; });
    candidates.forEach(function (n) {
      // one strike counts once: skip a note heard in the last 0.5 s unless a new onset came since
      if (recent[n] && now - recent[n] < 0.5 && recent[n] > lastOnset) return;
      var ok = check(n);
      streak[n] = ok ? (streak[n] || 0) + 1 : 0;
      if (streak[n] >= 2) { recent[n] = now; streak[n] = 0; out.push(n); } // seen in two frames in a row
    });
    return out;
    function check(n) {
      var a = sal(lin, n);
      if (a.s < noise * thr) return;
      var lo = sal(lin, n - 1).s, hi = sal(lin, n + 1).s;
      if (a.s < 1.35 * Math.max(lo, hi)) return;              // not a neighbouring semitone
      // the octave above shares only the even harmonics: a real note needs its odd ones too
      if (a.odd < (cset[n + 12] ? 0.25 : 0.28) * a.s) return;
      if (!cset[n - 12]) {                                     // not the octave below
        // a note an octave lower would add energy at f/2 and 1.5f (skip 1.5f when the chord has the fifth above)
        var sub = peak(lin, a.f0 / 2) + (cset[n + 7] || cset[n + 19] ? 0 : peak(lin, a.f0 * 1.5)), own = peak(lin, a.f0) + peak(lin, a.f0 * 2);
        if (sub > 0.6 * own) return;
      }
      // must be newly sounding: after a loud onset, compared with the spectrum before it;
      // otherwise (soft notes in a noisy room) the note's own harmonics must have risen sharply
      if (inOnset && (!ref || a.s >= 1.5 * sal(ref, n).s)) return true;
      if (hist.length < 12) return;
      var before = Infinity;
      for (var q = hist.length - 12; q <= hist.length - 7; q++) before = Math.min(before, sal(hist[q], n).s);
      return a.s >= 2.2 * before;
    }
  }

  return {
    start: start, stop: stop, frame: frame,
    get on() { return on; },
    get level() { return level; },
    set sens(v) { sens = v; }, get sens() { return sens; }
  };
})();
