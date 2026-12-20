// Fallboard: audio engine (Web Audio).
// Sampled Salamander grand piano, simple synth voices for backing parts, synthesized drums and metronome.
var Sound = (function () {
  'use strict';
  var ctx = null, master, comp, buses = {}, samples = {}, sampleKeys = [], loaded = 0, total = 0;
  var live = new Set(); // scheduled sources that can be stopped on seek/pause
  var noiseBuf = null;

  function init() {
    if (ctx) return ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC({ latencyHint: 'interactive' });
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { }
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 4;
    master = ctx.createGain(); master.gain.value = 0.9;
    master.connect(comp); comp.connect(ctx.destination);
    ['me', 'guide', 'backing', 'drums', 'click'].forEach(function (b) {
      buses[b] = ctx.createGain(); buses[b].connect(master);
    });
    var len = ctx.sampleRate * 1, nb = ctx.createBuffer(1, len, ctx.sampleRate), data = nb.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    noiseBuf = nb;
    return ctx;
  }

  function unlock() {
    init();
    if (ctx.state !== 'running') ctx.resume();
    // iOS: a short silent buffer starts the output
    var s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, 22050); s.connect(ctx.destination); s.start(0);
  }

  function setVolume(bus, v) { if (buses[bus]) buses[bus].gain.setTargetAtTime(v, ctx.currentTime, 0.02); }

  function loadPiano(base, onProgress) {
    init();
    var list = [];
    for (var m = 21; m <= 108; m += 3) list.push(m);
    total = list.length; loaded = 0;
    return Promise.all(list.map(function (m) {
      return fetch(base + 'p' + m + '.mp3').then(function (r) {
        if (!r.ok) throw new Error('sample ' + m);
        return r.arrayBuffer();
      }).then(function (ab) {
        return new Promise(function (res, rej) { ctx.decodeAudioData(ab, res, rej); });
      }).then(function (buf) {
        samples[m] = buf; loaded++; onProgress && onProgress(loaded, total);
      }).catch(function () { loaded++; onProgress && onProgress(loaded, total); });
    })).then(function () { sampleKeys = Object.keys(samples).map(Number).sort(function (a, b) { return a - b; }); });
  }

  function nearest(m) {
    var best = sampleKeys[0], bd = 999;
    for (var i = 0; i < sampleKeys.length; i++) { var dd = Math.abs(sampleKeys[i] - m); if (dd < bd) { bd = dd; best = sampleKeys[i]; } }
    return best;
  }

  function track(src, stopAt) {
    var h = { src: src, gain: null };
    live.add(h);
    src.onended = function () { live.delete(h); };
    return h;
  }

  // Piano voice. when: ctx time. dur: seconds or null (held until release()).
  function piano(m, when, dur, vel, bus) {
    if (!sampleKeys.length) return synth('soft', m, when, dur, vel, bus);
    var sm = nearest(m), src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = samples[sm];
    src.playbackRate.value = Math.pow(2, (m - sm) / 12);
    var amp = 0.15 + 0.85 * Math.pow((vel || 80) / 127, 1.6);
    g.gain.setValueAtTime(amp, when);
    src.connect(g); g.connect(buses[bus || 'me']);
    src.start(when);
    var h = track(src); h.gain = g;
    h.release = function (at) {
      at = Math.max(at || ctx.currentTime, when + 0.02);
      g.gain.cancelScheduledValues(at); g.gain.setValueAtTime(amp, at);
      g.gain.setTargetAtTime(0, at, 0.09);
      try { src.stop(at + 0.6); } catch (e) { }
    };
    if (dur != null) h.release(when + Math.max(dur, 0.08));
    return h;
  }

  var SYN = {
    soft: { type: 'triangle', a: 0.005, d: 0.4, s: 0.35, r: 0.25, cut: 4000, gain: 0.5 },
    strings: { type: 'sawtooth', a: 0.12, d: 0.3, s: 0.8, r: 0.5, cut: 1600, gain: 0.16, detune: 7 },
    organ: { type: 'square', a: 0.01, d: 0.1, s: 0.9, r: 0.08, cut: 2400, gain: 0.12 },
    guitar: { type: 'sawtooth', a: 0.003, d: 0.9, s: 0.0, r: 0.2, cut: 2600, cutEnd: 500, gain: 0.3, strum: 0.018 },
    bass: { type: 'triangle', a: 0.005, d: 0.5, s: 0.5, r: 0.12, cut: 900, gain: 0.7 },
    lead: { type: 'sawtooth', a: 0.02, d: 0.2, s: 0.6, r: 0.15, cut: 2200, gain: 0.14 }
  };
  var strumCount = {};
  function synth(kind, m, when, dur, vel, bus) {
    if (kind === 'piano') return piano(m, when, dur, vel, bus);
    var p = SYN[kind] || SYN.soft;
    if (p.strum) { // light strum for chords that start together
      var key = Math.round(when * 100); strumCount[key] = (strumCount[key] || 0) + 1;
      when += (strumCount[key] - 1) * p.strum;
    }
    var f = 440 * Math.pow(2, (m - 69) / 12), amp = p.gain * (0.4 + 0.6 * (vel || 80) / 127);
    var o = ctx.createOscillator(), flt = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = p.type; o.frequency.value = f;
    var o2 = null;
    if (p.detune) { o2 = ctx.createOscillator(); o2.type = p.type; o2.frequency.value = f; o2.detune.value = p.detune; o2.connect(flt); }
    flt.type = 'lowpass'; flt.frequency.setValueAtTime(p.cut, when);
    if (p.cutEnd) flt.frequency.exponentialRampToValueAtTime(p.cutEnd, when + p.d);
    o.connect(flt); flt.connect(g); g.connect(buses[bus || 'backing']);
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(amp, when + p.a);
    g.gain.setTargetAtTime(amp * p.s, when + p.a, p.d / 3);
    o.start(when); if (o2) o2.start(when);
    var h = track(o);
    h.release = function (at) {
      at = Math.max(at || ctx.currentTime, when + p.a);
      g.gain.cancelScheduledValues(at);
      g.gain.setTargetAtTime(0, at, p.r / 3);
      try { o.stop(at + p.r * 2); if (o2) o2.stop(at + p.r * 2); } catch (e) { }
    };
    h.stopNow = function () { try { o.stop(); if (o2) o2.stop(); } catch (e) { } };
    if (dur != null) h.release(when + Math.max(dur, 0.06));
    return h;
  }

  function noise(when, dur, filterType, freq, amp, bus) {
    var s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; f.type = filterType; f.frequency.value = freq;
    g.gain.setValueAtTime(amp, when); g.gain.exponentialRampToValueAtTime(0.001, when + dur);
    s.connect(f); f.connect(g); g.connect(buses[bus]);
    s.start(when); s.stop(when + dur + 0.02); track(s);
  }
  function tone(when, f0, f1, dur, amp, bus, type) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f0, when); o.frequency.exponentialRampToValueAtTime(f1, when + dur);
    g.gain.setValueAtTime(amp, when); g.gain.exponentialRampToValueAtTime(0.001, when + dur);
    o.connect(g); g.connect(buses[bus]); o.start(when); o.stop(when + dur + 0.02); track(o);
  }
  function drum(kind, when, vel) {
    var a = (vel || 100) / 127;
    if (kind === 'kick') tone(when, 120, 42, 0.32, 0.9 * a, 'drums');
    else if (kind === 'snare') { noise(when, 0.16, 'highpass', 1500, 0.45 * a, 'drums'); tone(when, 220, 160, 0.08, 0.3 * a, 'drums', 'triangle'); }
    else if (kind === 'rim') noise(when, 0.05, 'bandpass', 2500, 0.35 * a, 'drums');
    else if (kind === 'hat') noise(when, 0.045, 'highpass', 7000, 0.22 * a, 'drums');
    else if (kind === 'openhat') noise(when, 0.25, 'highpass', 6500, 0.2 * a, 'drums');
    else if (kind === 'crash') noise(when, 1.0, 'highpass', 4000, 0.25 * a, 'drums');
    else if (kind === 'tom') tone(when, 180, 90, 0.25, 0.6 * a, 'drums');
    else if (kind === 'tamb') noise(when, 0.08, 'bandpass', 9000, 0.25 * a, 'drums');
  }
  function gmDrum(n, when, vel) {
    var map = { 35: 'kick', 36: 'kick', 37: 'rim', 38: 'snare', 39: 'snare', 40: 'snare', 42: 'hat', 44: 'hat', 46: 'openhat', 49: 'crash', 57: 'crash', 51: 'hat', 54: 'tamb' };
    drum(map[n] || (n < 54 ? 'tom' : 'hat'), when, vel);
  }
  function click(when, accent) {
    tone(when, accent ? 1760 : 1175, accent ? 1700 : 1150, 0.05, accent ? 0.6 : 0.4, 'click', 'square');
  }

  function stopAll() {
    var now = ctx ? ctx.currentTime : 0;
    live.forEach(function (h) {
      try {
        if (h.gain) { h.gain.gain.cancelScheduledValues(now); h.gain.gain.setTargetAtTime(0, now, 0.03); h.src.stop(now + 0.15); }
        else if (h.stopNow) h.stopNow(); else h.src.stop(now + 0.01);
      } catch (e) { }
    });
    live.clear();
    strumCount = {};
  }

  return {
    init: init, unlock: unlock, loadPiano: loadPiano, piano: piano, synth: synth, drum: drum, gmDrum: gmDrum,
    click: click, stopAll: stopAll, setVolume: setVolume,
    get ctx() { return ctx; },
    get ready() { return sampleKeys.length > 0; }
  };
})();
