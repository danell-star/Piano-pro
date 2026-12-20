// Fallboard: library, player engine, renderer and input.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var COL = {
    R: '#f0614f', Rd: '#c94b3b', Rhit: '#ffb2a6',
    L: '#3f9be0', Ld: '#2f7bb6', Lhit: '#a9d8fb',
    miss: '#5b524a', ivory: '#f6f1e6', lacquer: '#14110d', wrong: '#8f857a'
  };
  var STEPS = [
    { n: 'Lyssna', d: 'Lyssna på stycket i fullt tempo och se var tonerna landar.', set: { hands: 'N', rate: 1, wait: false, loop: false, guide: false, speedUp: false } },
    { n: 'Höger hand', d: 'Vänteläge i 60 %: musiken väntar tills du trycker på rätt tangenter.', set: { hands: 'R', rate: 0.6, wait: true, loop: false, speedUp: false } },
    { n: 'Vänster hand', d: 'Samma sak för vänster hand, medan höger hand spelar med.', set: { hands: 'L', rate: 0.6, wait: true, loop: false, speedUp: false } },
    { n: 'Båda händerna', d: 'Båda händerna, fortfarande i vänteläge. Först rätt, sedan snabbt.', set: { hands: 'B', rate: 0.6, wait: true, loop: false, speedUp: false } },
    { n: 'Upp i tempo', d: 'Båda händerna i takt, med en loop på 4 takter. Varje varv med minst 90 % rätt höjer tempot 5 %.', set: { hands: 'B', rate: 0.7, wait: false, loop: true, speedUp: true } }
  ];
  var LEVELS = ['', 'Nybörjare', 'Medel', 'Avancerad'];
  // Swedish display names for instruments, keys and source credits
  var INST = { piano: 'piano', organ: 'orgel', guitar: 'gitarr', bass: 'bas', strings: 'stråkar', lead: 'blås/lead', drums: 'trummor' };
  function svInst(x) { return INST[x] || x; }
  var WITH = { 'voice': 'sång', 'violin': 'fiol', 'viola': 'altfiol', "'cello": 'cello', 'cello': 'cello', 'flute': 'flöjt', 'clarinet': 'klarinett', 'trumpet': 'trumpet', 'horn': 'valthorn', 'oboe': 'oboe', 'bassoon': 'fagott', 'choir': 'kör', 'orchestra': 'orkester', 'percussion': 'slagverk', 'orgue': 'orgel', 'organ': 'orgel', 'guitar': 'gitarr', 'bass': 'bas', 'baritone': 'baryton', 'strings': 'stråkar', 'drums': 'trummor', 'lead': 'blås/lead', 'or': 'eller', 'recorder': 'blockflöjt', 'harp': 'harpa', 'saxophone': 'saxofon', 'trombone': 'trombon' };
  function svWith(t) {
    var out = String(t || '').replace(/'?[A-Za-z]+/g, function (w) { var v = WITH[w.toLowerCase()]; return v ? v : w; });
    return out.charAt(0).toUpperCase() + out.slice(1);
  }
  var KEYSV = { 'C': 'C', 'C♯': 'Ciss', 'D♭': 'Dess', 'D': 'D', 'D♯': 'Diss', 'E♭': 'Ess', 'E': 'E', 'F': 'F', 'F♯': 'Fiss', 'G♭': 'Gess', 'G': 'G', 'G♯': 'Giss', 'A♭': 'Ass', 'A': 'A', 'A♯': 'Aiss', 'B♭': 'B', 'B': 'H', 'C♭': 'Cess' };
  function svKey(k) { var m = /^([A-G][♯♭]?) (major|minor)$/.exec(k || ''); return m ? (KEYSV[m[1]] || m[1]) + (m[2] === 'major' ? '-dur' : '-moll') : (k || ''); }
  function svCredit(c) { return String(c || '').replace(/^Typeset by /, 'Notsatt av '); }

  // ---------- storage ----------
  function load(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }

  var S = Object.assign({
    hands: 'R', rate: 1, wait: false, loop: false, loopA: 0, loopB: 0, metro: false, countIn: true,
    backing: true, backVol: 70, band: false, drumVol: 60, metroVol: 60, guide: false, names: true, zoom: 100, speedUp: false, micSens: 50
  }, load('fb.s', {}));
  var progress = load('fb.p', {});
  var myFiles = load('fb.files', []);
  var learnPref = load('fb.learn', {});

  // ---------- state ----------
  var LIB = [], cache = {}, entry = null, song = null, lay = null, step = null;
  var P = {
    t: 0, playing: false, holding: false, anchorCtx: 0, anchorSong: 0, countUntil: 0,
    events: [], ei: 0, schedT: -1, groups: [], gi: 0, learned: [], mi: 0,
    stats: { hit: 0, miss: 0, wrong: 0 }, pressed: new Map(), voices: new Map(), lo: 48, hi: 83, self: []
  };
  var filter = 'all';

  // ---------- helpers ----------
  function lower(arr, t, key) { var lo = 0, hi = arr.length; while (lo < hi) { var m = (lo + hi) >> 1; if (arr[m][key || 't'] < t) lo = m + 1; else hi = m; } return lo; }
  function fmtTime(s) { s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function learnedRoles() { var h = S.hands; return { R: h === 'R' || h === 'B', L: h === 'L' || h === 'B' }; }
  function learning() { return S.hands !== 'N'; }
  function ctxNow() {
    var c = Sound.ctx;
    if (!c) return performance.now() / 1000;
    if (c.getOutputTimestamp) {
      var o = c.getOutputTimestamp();
      if (o && o.contextTime > 0 && o.performanceTime > 0) return o.contextTime + (performance.now() - o.performanceTime) / 1000;
    }
    return c.currentTime;
  }
  var toastT = 0;
  function toast(msg) { var el = $('toast'); el.textContent = msg; el.style.opacity = 1; clearTimeout(toastT); toastT = setTimeout(function () { el.style.opacity = 0; }, 2200); }

  // ---------- library ----------
  function fetchSong(e) {
    if (cache[e.id]) return Promise.resolve(cache[e.id]);
    // Library songs ship as JSON wrappers around the MIDI bytes (base64), because the host serves no .mid files.
    var p = e.data ? Promise.resolve(b64ToBuf(e.data)) : e.src ? fetch(e.src).then(function (r) { if (!r.ok) throw new Error('missing'); return r.arrayBuffer(); }) : fetch('songs/' + e.file.replace(/\.midi?$/i, '.json')).then(function (r) { if (!r.ok) throw new Error('missing'); return r.json(); }).then(function (j) { return b64ToBuf(j.data); });
    return p.then(function (buf) { var s = Midi.build(Midi.parse(buf), e); cache[e.id] = s; return s; });
  }
  function b64ToBuf(b64) { var bin = atob(b64), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; }
  function bufToB64(buf) { var u = new Uint8Array(buf), s = ''; for (var i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); }

  var CHIPS = [['all', 'Alla låtar'], ['1', 'Nybörjare'], ['2', 'Medel'], ['3', 'Avancerad'], ['carols', 'Julsånger'], ['band', 'Med kompband'], ['catalog', 'Mutopia-katalogen'], ['mine', 'Mina filer']];
  function renderChips() {
    $('chips').innerHTML = CHIPS.map(function (c) { return '<button class="chip" data-f="' + c[0] + '" aria-pressed="' + (filter === c[0]) + '">' + c[1] + (c[0] === 'catalog' && CAT ? ' <small>' + CAT.length + '</small>' : '') + '</button>'; }).join('');
  }
  // ----- searchable catalogue: every Mutopia piece with a piano part, compiled to MIDI (songs/catalog.json) -----
  var CAT = null, catP = null, query = '', shown = 60, recent = load('fb.recent', []);
  function loadCatalog() {
    if (!catP) catP = fetch('songs/catalog.json').then(function (r) { if (!r.ok) throw new Error('missing'); return r.json(); }).then(function (c) {
      var have = {}; LIB.forEach(function (e) { if (e.url) have[e.url] = 1; });
      c = c.filter(function (e) { return !have[e.url]; }); // pieces already in the built-in library
      c.forEach(function (e) { e._t = norm(e.title + ' ' + (e.sub || '')); e._c = norm(e.composer); e._x = norm([e.style, STYLE_SV[e.style] || '', e.with, svWith(e.with), e.key, svKey(e.key), e.year].join(' ')); });
      CAT = c; renderChips(); return c;
    });
    return catP;
  }
  // Swedish search words for catalogue styles and library categories
  var STYLE_SV = { Classical: 'klassisk wienklassisk', Romantic: 'romantik romantisk', Romantique: 'romantik romantisk', Baroque: 'barock', Jazz: 'jazz ragtime', Folk: 'folkmusik folkvisa', Hymn: 'psalm koral', Song: 'sång visa', 'strophic with chorus': 'sång visa', March: 'marsch', Technique: 'teknik etyd övning', Modern: 'modern', 'Avant-garde': 'avantgarde modern', Renaissance: 'renässans', 'Popular / Dance': 'populär dans' };
  var CAT_SV = { classical: 'klassisk', carols: 'jul julsång julsånger', folk: 'folkmusik folkvisa', mine: 'mina filer' };
  function norm(t) { return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ß/g, 'ss').replace(/[^a-z0-9#]+/g, ' ').trim(); }
  function score(e, words) {
    // Every word must match somewhere; title matches rank above composer, composer above the rest.
    var t = e._t || (e._t = norm(e.title + ' ' + (e.alt || '') + ' ' + (e.sub || ''))), c = e._c || (e._c = norm(e.composer)), x = e._x || (e._x = norm([e.style, e.with, svWith(e.with), e.cat, CAT_SV[e.cat] || '', svKey(e.key)].join(' '))), sc = 0;
    for (var i = 0; i < words.length; i++) {
      var w = words[i], re = new RegExp('(^| )' + w.replace(/[#]/g, '\\$&'));
      if (re.test(t)) sc += 6; else if (t.indexOf(w) >= 0) sc += 3;
      else if (re.test(c)) sc += 4; else if (c.indexOf(w) >= 0) sc += 2;
      else if (x.indexOf(w) >= 0) sc += 1;
      else return 0;
    }
    return sc;
  }
  function search(list, q) {
    var words = norm(q).split(' ').filter(Boolean);
    if (!words.length) return list.slice();
    return list.map(function (e) { return [e, score(e, words)]; }).filter(function (r) { return r[1] > 0; })
      .sort(function (a, b) { return b[1] - a[1] || (a[0].level || 9) - (b[0].level || 9) || (a[0].title < b[0].title ? -1 : 1); }).map(function (r) { return r[0]; });
  }
  function levelOk(e) { return !/^[123]$/.test(filter) || String(e.level) === filter; }
  function allEntries() { return LIB.concat(myFiles.map(function (f) { return { id: f.id, title: f.name, composer: 'Din MIDI-fil', level: 0, cat: 'mine', data: f.data, sub: '' }; }), recent, CAT || [], BM ? BM.items : []); }
  function rememberRecent(e) {
    if (e.cat !== 'catalog' && e.cat !== 'bitmidi') return;
    var keep = {}; Object.keys(e).forEach(function (k) { if (k[0] !== '_' && k !== 'state') keep[k] = e[k]; });
    recent = [keep].concat(recent.filter(function (r) { return r.id !== e.id; })).slice(0, 12);
    save('fb.recent', recent);
  }
  function section(title, sub, items, more) {
    return '<section class="sec"><h2>' + title + '</h2>' + (sub ? '<p>' + sub + '</p>' : '') + '<div class="grid">' + items.map(card).join('') + '</div>' + (more || '') + '</section>';
  }
  function renderLib() {
    var q = query.trim();
    if (q || filter === 'catalog') return renderSearch(q);
    var list = allEntries().filter(function (e) {
      if (e.cat === 'catalog' || e.cat === 'bitmidi') return false;
      if (filter === 'all') return true;
      if (filter === 'carols') return e.cat === 'carols';
      if (filter === 'band') return e.band;
      if (filter === 'mine') return e.cat === 'mine';
      return String(e.level) === filter;
    });
    var groups = [
      ['Klassiskt piano', 'Båda händerna utskrivna, från upphovsrättsfria partitur. Höger hand i korall, vänster hand i blått.', function (e) { return e.cat === 'classical'; }],
      ['Julsånger', 'Melodin i höger hand, ackorden i vänster, med ett kompband som spelar med.', function (e) { return e.cat === 'carols'; }],
      ['Folkmusik', 'Reels och jiggar med ackordkomp och trummor.', function (e) { return e.cat === 'folk'; }],
      ['Mina filer', 'MIDI-filer du har öppnat. De sparas i den här webbläsaren.', function (e) { return e.cat === 'mine'; }]
    ];
    var rec = filter === 'all' || /^[123]$/.test(filter) ? recent.filter(levelOk) : [];
    var html = (rec.length ? section('Senast öppnade från sökningen', '', rec) : '') + groups.map(function (g) {
      var items = list.filter(g[2]);
      if (!items.length && !(g[0] === 'Mina filer' && filter === 'mine')) return '';
      if (!items.length) return '<section class="sec"><h2>' + g[0] + '</h2><p>' + g[1] + '</p><div class="empty">Öppna en .mid-fil från Filer, iCloud Drive eller dina nedladdningar. Appen hittar pianostämman och delar upp den på händerna.</div></section>';
      return section(g[0], g[1], items);
    }).join('');
    $('songs').innerHTML = html;
    thumbs(list.concat(rec));
  }
  function renderSearch(q) {
    var own = LIB.concat(myFiles.map(function (f) { return { id: f.id, title: f.name, composer: 'Din MIDI-fil', level: 0, cat: 'mine', data: f.data, sub: '' }; }));
    var mine = q ? search(own, q).filter(levelOk) : [];
    var head = '';
    if (!CAT) {
      $('songs').innerHTML = (mine.length ? section('I ditt bibliotek', '', mine) : '') + '<section class="sec"><h2>Mutopia-katalogen</h2><p class="empty">Laddar katalogen…</p></section>';
      thumbs(mine);
      loadCatalog().then(function () { if (query.trim() === q || (!q && filter === 'catalog')) renderLib(); }).catch(function () {
        $('songs').innerHTML = (mine.length ? section('I ditt bibliotek', '', mine) : '') + '<p class="empty">Katalogen gick inte att ladda. Kontrollera anslutningen och försök igen.</p>';
      });
      return;
    }
    var hits = search(CAT, q).filter(levelOk);
    if (!q) hits.sort(function (a, b) { return (a.composer < b.composer ? -1 : a.composer > b.composer ? 1 : 0) || (a.title < b.title ? -1 : 1); });
    var more = hits.length > shown ? '<button class="more" id="moreBtn">Visa ' + Math.min(60, hits.length - shown) + ' till (' + (hits.length - shown) + ' kvar)</button>' : '';
    var sub = (q ? hits.length + (hits.length === 1 ? ' stycke' : ' stycken') + ' med pianostämma matchar ”' + esc(q) + '”. ' : CAT.length + ' fria stycken med pianostämma från Mutopia Project. ') +
      'Appen tar pianostämman och delar upp den på händerna. Nivåerna är uppskattade utifrån hur tätt tonerna kommer och hur mycket ackord det är.';
    var html = (mine.length ? section('I ditt bibliotek', '', mine) : '') +
      (hits.length ? section('Mutopia-katalogen', sub, hits.slice(0, shown), more) : mine.length ? '' :
        '<section class="sec"><h2>Mutopia-katalogen</h2><p class="empty">Inget stycke matchar ”' + esc(q) + '”' + (/^[123]$/.test(filter) ? ' på den här nivån' : '') + '. Prova en kompositörs efternamn, ett ord ur titeln som ”sonatina” eller ”waltz” (titlarna står på originalspråket), eller ett instrument som ”fiol”.</p></section>');
    $('songs').innerHTML = html + (q ? bmSection() : '');
    thumbs(mine.concat(hits.slice(0, shown), q ? bmVisible() : []));
  }

  // ----- BitMidi: a large free MIDI site with an open search API. Files are checked for a real piano part on the device. -----
  var BITMIDI = 'https://bitmidi.com', BM = null, bmT;
  function bmName(n) { return String(n || '').replace(/\.midi?$/i, '').replace(/[_]+/g, ' ').replace(/\s*-\s*/g, ' – ').replace(/\s+/g, ' ').trim(); }
  function bmSearch(q) {
    q = q.trim();
    if (q.length < 2) { BM = null; return; }
    if (BM && BM.q === q) return;
    BM = { q: q, items: [], page: -1, pages: 1, total: 0, busy: false, err: '', all: false, queue: [], running: 0 };
    bmMore();
  }
  function bmMore() {
    var b = BM; if (!b || b.busy || b.page + 1 >= b.pages) return;
    b.busy = true; b.err = ''; bmRender();
    fetch(BITMIDI + '/api/midi/search?q=' + encodeURIComponent(b.q) + '&page=' + (b.page + 1) + '&pageSize=50').then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status); return r.json();
    }).then(function (j) {
      if (BM !== b) return;
      var res = (j && j.result) || {};
      b.page++; b.pages = res.pageTotal || 0; b.total = res.total || 0; b.busy = false;
      (res.results || []).forEach(function (r) {
        if (!r.id || !r.downloadUrl) return;
        var e = { id: 'bm' + r.id, title: bmName(r.name), composer: 'BitMidi', sub: '', cat: 'bitmidi', level: 0, src: BITMIDI + r.downloadUrl, url: BITMIDI + (r.url || ''), credit: 'Uppladdad till BitMidi av användarna', license: 'rättigheterna tillhör ägarna', state: 'wait' };
        b.items.push(e); b.queue.push(e);
      });
      bmPump(); bmRender();
    }).catch(function (err) {
      if (BM !== b) return;
      b.busy = false; b.err = navigator.onLine === false ? 'Du är offline.' : 'BitMidi gick inte att nå (' + err.message + ').'; bmRender();
    });
  }
  function bmPump() {
    var b = BM;
    while (b && b.running < 4 && b.queue.length) (function (e) {
      b.running++;
      fetchSong(e).then(function (s) {
        var info = Midi.pianoInfo(s);
        e.state = info.piano ? 'piano' : 'nopiano';
        e.dur = s.duration; e.sig = s.sig;
        e.with = info.piano ? (info.insts.length ? info.insts.slice(0, 3).map(function (x) { x = svInst(x); return x[0].toUpperCase() + x.slice(1); }).join(', ') + (info.insts.length > 3 ? '…' : '') : '') : '';
        e.sub = info.piano ? (info.others ? 'Piano + ' + info.others + (info.others > 1 ? ' andra stämmor' : ' annan stämma') : 'Bara piano') : 'Ingen pianostämma: du lär dig melodin';
        e.level = estLevel(s);
      }).catch(function () { e.state = 'bad'; delete cache[e.id]; }).then(function () {
        b.running--; if (BM === b) { bmPump(); bmRender(); }
      });
    })(b.queue.shift());
  }
  function estLevel(s) {
    var n = 0, on = {};
    s.parts.forEach(function (p) { if (p.role === 'R' || p.role === 'L') p.notes.forEach(function (x) { n++; on[Math.round(x.start * 50)] = 1; }); });
    var k = Object.keys(on).length; if (!k || !s.duration) return 0;
    var sc = n / s.duration + (n / k - 1) * 1.5;
    return sc < 6 ? 1 : sc < 9.5 ? 2 : 3;
  }
  function bmVisible() {
    if (!BM) return [];
    return BM.items.filter(function (e) { return (e.state === 'piano' || (BM.all && e.state === 'nopiano')) && levelOk(e); });
  }
  function bmSection() {
    var b = BM, q = query.trim();
    var head = '<section class="sec" id="bmSec"><h2>Från BitMidi</h2><p>MIDI-filer som BitMidis användare har laddat upp, bland annat pop-, film- och spelmusik. Appen laddar ner varje träff och behåller dem som har en riktig pianostämma. Filerna tillhör sina rättighetsinnehavare; använd dem för din egen övning.</p>';
    if (q.length < 2) return '';
    if (!b || b.q !== q) return head + '<p class="empty">Söker på BitMidi…</p></section>';
    var vis = bmVisible(), done = b.items.filter(function (e) { return e.state !== 'wait'; }).length;
    var withPiano = b.items.filter(function (e) { return e.state === 'piano'; }).length;
    var checking = done < b.items.length;
    var status = b.items.length ? 'Kontrollerat ' + done + ' av ' + b.items.length + (b.total > b.items.length ? ' (' + b.total + ' träffar totalt)' : '') + ' · ' + withPiano + ' med pianostämma' + (checking ? '…' : '.') : '';
    var body = vis.length ? '<div class="grid">' + vis.map(card).join('') + '</div>' :
      b.err ? '' : !checking && !b.busy ? '<p class="empty">' + (b.items.length ? 'Ingen av filerna har en pianostämma' + (/^[123]$/.test(filter) ? ' på den här nivån' : '') + '.' : 'BitMidi har ingen fil som matchar ”' + esc(q) + '”.') + '</p>' : '';
    var more = '';
    if (!b.err && !checking && !b.busy && b.page + 1 < b.pages) more += '<button class="more" data-bm="more">Sök fler filer på BitMidi</button>';
    if (b.items.some(function (e) { return e.state === 'nopiano'; })) more += '<button class="more" data-bm="all">' + (b.all ? 'Dölj filer utan pianostämma' : 'Visa även filer utan pianostämma (lär dig melodin)') + '</button>';
    return head + (status ? '<p class="bmst" aria-live="polite">' + status + '</p>' : '') + (b.err ? '<p class="empty">' + esc(b.err) + ' <button class="lnk" data-bm="retry">Försök igen</button></p>' : '') + body + (b.busy ? '<p class="bmst">Laddar…</p>' : '') + '<div class="mrow">' + more + '</div></section>';
  }
  function bmRender() {
    var sec = document.getElementById('bmSec'); if (!sec) return;
    var y = window.scrollY, tmp = document.createElement('div'); tmp.innerHTML = bmSection();
    if (!tmp.firstChild) return;
    sec.replaceWith(tmp.firstChild); window.scrollTo(0, y);
    thumbs(bmVisible());
  }
  // Thumbnails load the MIDI, so catalogue cards only draw once they scroll into view.
  var thumbIO = 'IntersectionObserver' in window ? new IntersectionObserver(function (es) {
    es.forEach(function (x) {
      if (!x.isIntersecting) return;
      thumbIO.unobserve(x.target);
      var e = x.target._e; fetchSong(e).then(function (s) { thumb(e, s); }).catch(function () { });
    });
  }, { rootMargin: '300px' }) : null;
  function thumbs(list) {
    list.forEach(function (e) {
      var c = document.getElementById('th-' + e.id);
      if (e.cat === 'catalog' && thumbIO && c) { c._e = e; thumbIO.observe(c); }
      else fetchSong(e).then(function (s) { thumb(e, s); }).catch(function () { });
    });
  }
  function card(e) {
    var lv = e.level ? '<span class="lv" title="' + LEVELS[e.level] + (e.cat === 'catalog' || e.cat === 'bitmidi' ? ' (estimated)' : '') + '">' + [1, 2, 3].map(function (i) { return '<i class="' + (i <= e.level ? 'on' : '') + '"></i>'; }).join('') + ' ' + LEVELS[e.level] + '</span>' : '';
    var pr = progress[e.id], best = pr && pr.best != null ? '<span class="tag best">Best ' + pr.best + '%</span>' : '';
    return '<button class="card" data-id="' + esc(e.id) + '"><canvas class="roll" id="th-' + esc(e.id) + '" width="92" height="128"></canvas>' +
      '<h3>' + esc(e.title) + '</h3><div class="by">' + esc(e.composer) + ((e.cat === 'catalog' || e.cat === 'bitmidi') && e.sub ? ' · ' + esc(e.sub) : '') + '</div>' +
      '<div class="tags">' + lv + '<span class="tag" id="du-' + esc(e.id) + '">' + (e.dur ? fmtTime(e.dur) + ' · ' + esc(e.sig) : '') + '</span>' + (e.band ? '<span class="tag band">Band</span>' : '') + (e.with ? '<span class="tag with">+ ' + esc(e.with) + '</span>' : '') + best + '</div>' +
      (e.cat === 'mine' ? '<span class="del" role="button" aria-label="Remove file" data-del="' + esc(e.id) + '">×</span>' : '') + '</button>';
  }
  function thumb(e, s) {
    var c = document.getElementById('th-' + e.id), du = document.getElementById('du-' + e.id);
    if (du) du.textContent = fmtTime(s.duration) + ' · ' + s.sig;
    if (!c) return;
    var g = c.getContext('2d'), W = c.width, H = c.height, lo = 127, hi = 0;
    s.parts.forEach(function (p) { if (!p.drum) p.notes.forEach(function (n) { lo = Math.min(lo, n.n); hi = Math.max(hi, n.n); }); });
    g.fillStyle = '#0e0c09'; g.fillRect(0, 0, W, H);
    var span = Math.max(12, hi - lo + 1), first = Infinity;
    s.parts.forEach(function (p) { if (p.notes[0]) first = Math.min(first, p.notes[0].start); });
    var secs = 14, kw = W / span;
    s.parts.forEach(function (p) {
      if (p.drum) return;
      g.fillStyle = p.role === 'R' ? COL.R : p.role === 'L' ? COL.L : 'rgba(246,241,230,.35)';
      p.notes.forEach(function (n) {
        var a = n.start - first; if (a > secs) return;
        var y1 = H - (a / secs) * (H - 14), y0 = H - ((n.end - first) / secs) * (H - 14);
        g.fillRect((n.n - lo) * kw, y0 - 14, Math.max(2, kw - 1), Math.max(2, y1 - y0 - 1));
      });
    });
    g.fillStyle = COL.ivory; g.fillRect(0, H - 12, W, 12);
  }

  // ---------- open a song ----------
  function openSong(e, opts) {
    opts = opts || {};
    entry = e;
    rememberRecent(e);
    $('lib').hidden = true; $('player').hidden = false;
    heroRun = false;
    startPianoLoad();
    fetchSong(e).then(function (s) {
      song = s;
      $('pTitle').textContent = e.title;
      $('pSub').textContent = [e.composer, e.sub].filter(Boolean).join(' · ');
      if (!opts.keep) {
        S.band = !!e.band;
        S.loop = false; S.loopA = 0; S.loopB = 0;
      }
      setupMelody(s);
      if (s.melody) setLearn(learnPref[e.id] === 'melody' ? 'melody' : 'piano', true);
      W = 0; computeRange();
      P.playing = false; P.holding = false;
      P.t = firstNoteTime() > 1.5 ? Math.max(0, barStartBefore(firstNoteTime() - 0.05)) : 0;
      if (opts.t != null) P.t = opts.t;
      P.schedT = P.t - 1e-6;
      rebuild();
      renderTracks();
      syncLearn();
      syncUI();
      resize();
      if (!opts.keep) showIntro();
    }).catch(function (err) {
      toast('Kunde inte läsa MIDI-filen');
      closePlayer();
    });
  }
  function firstNoteTime() { var f = Infinity; song.parts.forEach(function (p) { if (p.notes[0]) f = Math.min(f, p.notes[0].start); }); return f === Infinity ? 0 : f; }
  function barStartBefore(t) { var i = lower(song.bars, t + 1e-6) - 1; return i >= 0 ? song.bars[i].t : 0; }
  function closePlayer() {
    pause(); Listen.stop(); syncMic();
    $('player').hidden = true; $('lib').hidden = false; $('sheet').classList.remove('open');
    entry = null; song = null;
    renderLib(); heroRun = true; requestAnimationFrame(heroFrame);
  }
  // Keyboard range: the notes of the hand(s) you play, minus the rarest 2% at each end.
  function computeRange() {
    var L = learnedRoles(), listen = !learning(), ns = [];
    song.parts.forEach(function (p) {
      if (p.drum || p.role === 'M' || p.role === 'B') return;
      if (listen || L[p.role]) p.notes.forEach(function (n) { ns.push(n.n); });
    });
    if (!ns.length) song.parts.forEach(function (p) { if (!p.drum) p.notes.forEach(function (n) { ns.push(n.n); }); });
    ns.sort(function (a, b) { return a - b; });
    var lo = 48, hi = 83;
    if (ns.length) {
      var cut = listen ? 0 : Math.floor(ns.length * 0.02);
      lo = ns[cut]; hi = ns[ns.length - 1 - cut];
    }
    lo = lo - (lo % 12); hi = hi + (11 - (hi % 12));
    var flip = false;
    while (hi - lo + 1 < 24) { if ((flip && lo >= 33) || hi >= 96) lo -= 12; else hi += 12; flip = !flip; }
    P.lo = Math.max(21, lo); P.hi = Math.min(108, hi);
    if (W) lay = layout(P.lo, P.hi, W);
  }
  function inRange(n) { return n >= P.lo && n <= P.hi; }

  // ---------- lesson plan ----------
  function stepsFor() {
    var hasL = song && song.parts.some(function (p) { return p.role === 'L'; });
    var hasR = song && song.parts.some(function (p) { return p.role === 'R'; });
    return STEPS.map(function (s, i) {
      var c = Object.assign({}, s, { i: i });
      if (i === 2 && entry && (entry.cat === 'carols' || entry.cat === 'folk')) c.d = 'Spela ackorden med vänster hand medan melodin spelas.';
      if (learnMode() === 'melody') {
        if (i === 1) { c.n = 'Melodi'; c.d = 'Vänteläge i 60 %: spela melodin med höger hand medan kompet väntar på dig.'; }
        if (i === 2) c.d = 'Pianots vänsterhand, medan melodin spelar med.';
        if (i === 3) c.n = 'Melodi och vänster hand';
      }
      if ((i === 2 || i === 3) && !hasL) c.skip = true;
      if (i === 1 && !hasR) c.skip = true;
      if (i === 4 && !(hasL && hasR)) { c.set = Object.assign({}, s.set, { hands: hasL ? 'L' : 'R' }); c.d = 'I takt, med en loop på 4 takter. Varje varv med minst 90 % rätt höjer tempot 5 %.'; }
      return c;
    }).filter(function (s) { return !s.skip; });
  }
  function showIntro() {
    pause();
    var e = entry, s = song;
    $('iTitle').textContent = e.title;
    $('iSub').textContent = [e.composer, e.sub].filter(Boolean).join(' · ');
    var nR = 0, nL = 0;
    s.parts.forEach(function (p) { if (p.role === 'R') nR += p.notes.length; if (p.role === 'L') nL += p.notes.length; });
    var facts = [e.level ? LEVELS[e.level] + (e.cat === 'catalog' || e.cat === 'bitmidi' ? ' (uppskattad)' : '') : '', e.with ? 'Spelar med: ' + svWith(e.with) : '', svKey(e.key || s.key), s.sig + '-takt', fmtTime(s.duration), (s.bars.length - 1) + ' takter', nR ? nR + ' toner i höger hand' : '', nL ? nL + ' toner i vänster hand' : ''].filter(Boolean);
    $('iFacts').innerHTML = facts.map(function (f) { return '<span class="tag">' + esc(f) + '</span>'; }).join('');
    var mode = learnMode();
    $('iLearn').hidden = !song.melody;
    if (song.melody) $('iLearn').innerHTML = '<span class="lbl">Lär dig</span><div class="seg two" role="group" aria-label="Vad du lär dig"><button data-l="piano" aria-pressed="' + (mode === 'piano') + '">Pianostämman</button><button data-l="melody" aria-pressed="' + (mode === 'melody') + '">' + (melodyLabel() ? 'Melodin (' + esc(melodyLabel()) + ')' : 'Melodin') + '</button></div>' +
      '<p class="hint">' + (mode === 'melody' ? 'Du spelar melodin' + (melodyLabel() ? ' (' + esc(melodyLabel()) + ')' : '') + ' på piano; resten av arrangemanget spelar med.' : 'Vill du hellre spela melodin? Välj Melodin så spelar du den på piano.') + '</p>';
    var pr = progress[e.id] || {};
    $('iSteps').innerHTML = stepsFor().map(function (st, k) {
      var sc = pr['s' + st.i];
      var scTxt = st.i === 0 ? (sc != null ? '<span class="sc done">Klar</span>' : '') : (sc != null ? '<span class="sc' + (sc >= 85 ? ' done' : '') + '">Bäst ' + sc + ' %</span>' : '');
      return '<li><button class="step" data-step="' + st.i + '"><span class="n">' + (k + 1) + '</span><span><b>' + st.n + '</b><span>' + st.d + '</span></span>' + scTxt + '</button></li>';
    }).join('');
    $('iCredit').innerHTML = e.url ? esc(svCredit(e.credit)) + ' · ' + esc(e.license) + ' · <a href="' + esc(e.url) + '" target="_blank" rel="noopener">Källa</a>' : 'Öppnad från din enhet.';
    $('intro').hidden = false;
  }
  function applyStep(i) {
    var st = stepsFor().filter(function (x) { return x.i === i; })[0] || STEPS[i];
    step = i;
    Object.assign(S, st.set);
    if (S.loop) setDefaultLoop(firstNoteTime(), true);
    $('intro').hidden = true; $('result').hidden = true;
    rebuild(); syncUI();
    seek(S.loop ? S.loopA : (firstNoteTime() > 1.5 ? barStartBefore(firstNoteTime() - 0.05) : 0));
    play();
  }

  // ---------- engine ----------
  function rebuild() { computeRange(); buildEvents(); buildGroups(); applyVolumes(); saveSettings(); if (W) resize(); }
  function buildEvents() {
    if (!song) return;
    var ev = [], L = learnedRoles(), listen = S.hands === 'N';
    song.parts.forEach(function (p) {
      if (p.role === 'M') return;
      if (p.drum) { if (S.backing || listen) p.notes.forEach(function (n) { ev.push({ t: n.start, k: 'g', n: n.n, v: n.v }); }); return; }
      var inst, bus;
      var outside = false;
      if (L[p.role]) { if (!S.guide) outside = true; inst = 'piano'; bus = 'guide'; }
      else { if (!S.backing && !listen) return; inst = p.backInst; bus = 'backing'; }
      p.notes.forEach(function (n) { if (outside && inRange(n.n)) return; ev.push({ t: n.start, k: 'n', n: n.n, v: n.v, d: Math.max(n.soundEnd, n.end) - n.start, inst: inst, bus: bus }); });
    });
    if (S.metro) song.beats.forEach(function (b) { ev.push({ t: b.t, k: 'c', a: b.accent }); });
    if (S.band) groove(ev);
    ev.sort(function (a, b) { return a.t - b.t; });
    P.events = ev;
    P.ei = lower(ev, Math.max(P.schedT, P.t - 1e-6) + 1e-6);
  }
  function groove(ev) {
    var f = firstNoteTime(), end = song.duration, startBar = song.bars.filter(function (b) { return b.n >= 1 && b.t >= f - 0.02; })[0];
    if (!startBar) return;
    var crash = true;
    song.beats.forEach(function (b) {
      if (b.t < startBar.t - 1e-3 || b.t > end) return;
      var nb = b.beats, k = b.beat;
      var kind = null;
      if (nb === 4) kind = k % 2 === 0 ? 'kick' : 'snare';
      else if (nb === 3) kind = k === 0 ? 'kick' : 'rim';
      else if (nb === 2) kind = k === 0 ? 'kick' : 'snare';
      else kind = k === 0 ? 'kick' : 'hat';
      ev.push({ t: b.t, k: 'd', d: kind, v: k === 0 ? 110 : 90 });
      if (crash && k === 0) { ev.push({ t: b.t, k: 'd', d: 'crash', v: 80 }); crash = false; }
      for (var s = 0; s < b.sub; s++) ev.push({ t: b.t + s * b.subT, k: 'd', d: 'hat', v: s === 0 ? 90 : 60 });
    });
  }
  function buildGroups() {
    if (!song) return;
    var L = learnedRoles(), notes = [];
    song.parts.forEach(function (p) { if (!p.drum && L[p.role]) p.notes.forEach(function (n) { if (inRange(n.n)) notes.push(n); }); });
    notes.sort(function (a, b) { return a.start - b.start || a.n - b.n; });
    var groups = [];
    notes.forEach(function (n) {
      var g = groups[groups.length - 1];
      if (g && n.start - g.t < 0.045) g.notes.push(n); else groups.push({ t: n.start, notes: [n] });
    });
    P.groups = groups; P.learned = notes;
    resetFrom(P.t);
  }
  function resetFrom(t) {
    P.gi = lower(P.groups, t - 1e-4);
    for (var i = P.gi; i < P.groups.length; i++) { var g = P.groups[i]; g.need = new Set(g.notes.map(function (n) { return n.n; })); }
    P.learned.forEach(function (n) { if (n.start >= t - 1e-4) { n.hit = false; n.miss = false; } });
    P.mi = lower(P.learned, t - 1e-4, 'start');
    P.stats = { hit: 0, miss: 0, wrong: 0 };
  }
  function reanchor(delay) {
    Sound.init();
    P.anchorCtx = Sound.ctx.currentTime + (delay || 0.03);
    P.anchorSong = P.t;
  }
  function seek(t) {
    if (!song) return;
    t = Math.max(0, Math.min(t, song.duration));
    Sound.ctx && Sound.stopAll();
    P.t = t; P.holding = false; P.schedT = t - 1e-6;
    P.ei = lower(P.events, t - 1e-6);
    resetFrom(t);
    if (P.playing) reanchor(0.05);
  }
  function play() {
    if (!song) return;
    Sound.unlock();
    $('intro').hidden = true; $('result').hidden = true;
    if (P.t >= song.duration - 0.05) seek(S.loop ? S.loopA : 0);
    if (S.loop && (P.t < S.loopA - 0.01 || P.t >= S.loopB)) seek(S.loopA);
    P.playing = true; P.holding = false;
    P.ei = lower(P.events, P.t - 1e-6); P.schedT = P.t - 1e-6;
    var delay = 0.06;
    if (S.countIn) {
      var bi = Math.max(0, lower(song.beats, P.t + 1e-4) - 1), b = song.beats[bi] || song.beats[0];
      var n = (b && b.beats) || 4, beatDur = ((b && b.subT * b.sub) || 0.5) / S.rate, t0 = Sound.ctx.currentTime + 0.08;
      for (var i = 0; i < n; i++) Sound.click(t0 + i * beatDur, i === 0);
      P.countUntil = t0 + n * beatDur; P.countBeat = beatDur; P.countN = n; P.countT0 = t0;
      delay = 0.08 + n * beatDur;
    }
    reanchor(delay);
    syncPlay();
  }
  function pause() {
    if (!P.playing) return;
    P.playing = false; P.holding = false; P.countUntil = 0;
    Sound.ctx && Sound.stopAll();
    syncPlay();
  }
  function togglePlay() { P.playing ? pause() : play(); }

  function schedule() {
    var c = Sound.ctx; if (!c) return;
    var g = S.wait && learning() ? P.groups[P.gi] : null;
    var cap = Infinity;
    if (g) cap = g.t;
    if (S.loop) cap = Math.min(cap, S.loopB);
    var horizon = Math.min(P.t + 0.3 * S.rate, cap);
    if (P.holding) horizon = cap;
    var ev = P.events, now = c.currentTime;
    while (P.ei < ev.length) {
      var e = ev[P.ei];
      if (e.t >= horizon) break;
      var when = P.anchorCtx + (e.t - P.anchorSong) / S.rate;
      if (when < now - 0.05) { P.ei++; continue; } // too late: skip
      when = Math.max(when, now);
      if (e.k === 'n') { Sound.synth(e.inst, e.n, when, e.d / S.rate, e.v, e.bus); selfNote(e.n, when); }
      else if (e.k === 'c') Sound.click(when, e.a);
      else if (e.k === 'd') Sound.drum(e.d, when, e.v);
      else if (e.k === 'g') Sound.gmDrum(e.n, when, e.v);
      P.schedT = e.t; P.ei++;
    }
  }

  function tick() {
    if (!P.playing || !song) return;
    var c = ctxNow();
    if (P.countUntil) {
      if (c < P.countUntil) {
        var k = Math.floor((c - P.countT0) / P.countBeat);
        $('count').hidden = k < 0; $('count').textContent = P.countN - Math.max(0, k);
        return;
      }
      P.countUntil = 0; $('count').hidden = true;
    }
    if (!P.holding) {
      var t = P.anchorSong + Math.max(0, c - P.anchorCtx) * S.rate;
      var g = S.wait && learning() ? P.groups[P.gi] : null;
      if (g && t >= g.t && (!S.loop || g.t < S.loopB)) { t = g.t; P.holding = true; }
      else if (S.loop && t >= S.loopB) { loopEnd(); return; }
      P.t = t;
      if (!S.loop && t >= song.duration + 0.6) { finish(); return; }
    }
    schedule();
    if (!S.wait && learning()) scoreMisses();
  }
  function scoreMisses() {
    var win = (Listen.on ? 0.25 + MIC_LAT : 0.2) * S.rate, L = P.learned;
    while (P.mi < L.length && L[P.mi].start < P.t - win) {
      var n = L[P.mi]; if (!n.hit) { n.miss = true; P.stats.miss++; } P.mi++;
    }
  }
  function accuracy() { var s = P.stats, tot = s.hit + s.miss + s.wrong; return tot ? Math.round(100 * s.hit / tot) : null; }
  function loopEnd() {
    var acc = accuracy();
    if (learning() && acc != null) {
      if (S.speedUp && acc >= 90 && S.rate < 1) { S.rate = Math.min(1, Math.round((S.rate + 0.05) * 100) / 100); syncUI(); saveSettings(); toast('Varv ' + acc + ' %: tempot höjs till ' + Math.round(S.rate * 100) + ' %'); }
      else toast('Varv ' + acc + ' %' + (S.speedUp && acc < 90 ? ': med 90 % höjs tempot' : ''));
      record(acc);
    }
    seek(S.loopA);
  }
  function finish() {
    var acc = accuracy();
    pause();
    P.t = song.duration;
    if (learning()) record(acc); else if (step === 0) record(100);
    var s = P.stats;
    $('rTitle').textContent = !learning() ? 'Det var hela stycket' : acc == null ? 'Klart' : acc >= 90 ? 'Bra spelat' : acc >= 70 ? 'Nästan där' : 'Fortsätt öva';
    $('rScore').textContent = learning() && acc != null ? acc + ' %' : '';
    $('rStats').innerHTML = learning() ? [['Rätt toner', s.hit], ['Missade', s.miss], ['Fel tangenter', s.wrong]].map(function (x) { return '<div><b>' + x[1] + '</b><span>' + x[0] + '</span></div>'; }).join('') : '';
    $('rStats').hidden = !learning();
    $('rTip').textContent = !learning() ? 'Prova nu själv, en hand i taget.' : acc >= 90 ? 'Redo för nästa steg, eller prova ett snabbare tempo.' : 'Loopa takterna som gick fel: tryck på Loopa och dra i handtagen på tidslinjen.';
    var nx = nextStep();
    $('rNext').hidden = nx == null;
    $('result').hidden = false;
  }
  function nextStep() {
    var st = stepsFor(), idx = -1;
    st.forEach(function (x, k) { if (x.i === step) idx = k; });
    return st[idx + 1] ? st[idx + 1].i : (step == null ? st[0].i : null);
  }
  function record(acc) {
    if (!entry || acc == null) return;
    var pr = progress[entry.id] = progress[entry.id] || {};
    if (step != null) pr['s' + step] = Math.max(pr['s' + step] || 0, acc);
    if (learning()) pr.best = Math.max(pr.best || 0, acc);
    save('fb.p', progress);
  }

  // ---------- user input ----------
  function press(n, vel) {
    Sound.unlock();
    if (P.voices.has(n)) P.voices.get(n).release();
    P.voices.set(n, Sound.piano(n, Sound.ctx.currentTime, null, vel || 96, 'me'));
    selfNote(n, Sound.ctx.currentTime);
    var r = judge(n);
    P.pressed.set(n, r);
  }
  function release(n) {
    var v = P.voices.get(n); if (v) { v.release(); P.voices.delete(n); }
    P.pressed.delete(n);
  }
  // ---------- microphone (real piano) ----------
  // Notes the app itself plays are remembered so the microphone doesn't mistake them for you.
  function selfNote(n, at) { P.self.push({ n: n, at: at }); if (P.self.length > 96) P.self.splice(0, P.self.length - 96); }
  function selfPlayed(n, now) {
    for (var i = P.self.length - 1; i >= 0; i--) {
      var s = P.self[i];
      if (s.at < now - 0.45) break;
      if (s.at <= now + 0.05 && (s.n - n) % 12 === 0) return true;
    }
    return false;
  }
  var MIC_LAT = 0.1; // seconds from key strike to detection
  function micCandidates() {
    if (!song || !learning()) return [];
    var out = {};
    if (S.wait) {
      var g = P.groups[P.gi];
      var paused = !P.playing && g && P.t <= g.t + 0.05;
      if (g && (P.holding || (P.playing && P.t >= g.t - 0.45 * S.rate) || paused)) g.need.forEach(function (n) { out[n] = 1; });
    } else if (P.playing) {
      var win = 0.25 * S.rate, t = P.t - MIC_LAT * S.rate, L = P.learned;
      for (var i = lower(L, t - win, 'start'); i < L.length && L[i].start <= t + win; i++) if (!L[i].hit && !L[i].miss) out[L[i].n] = 1;
    }
    return Object.keys(out).map(Number);
  }
  var heardT = 0;
  function micFrame() {
    if (!Listen.on || !Sound.ctx) return;
    var now = Sound.ctx.currentTime;
    var cands = micCandidates().filter(function (n) { return !selfPlayed(n, now); });
    var heard = Listen.frame(now, cands);
    heard.forEach(function (n) {
      var r = judge(n, MIC_LAT);
      P.pressed.set(n, r);
      setTimeout(function () { if (P.pressed.get(n) === r) P.pressed.delete(n); }, 280);
      $('hHeard').textContent = 'Hörde ' + Midi.noteName(n, true); heardT = performance.now();
    });
    if (performance.now() - heardT > 1500) $('hHeard').textContent = cands.length ? 'Lyssnar efter ' + cands.map(function (n) { return Midi.noteName(n, true); }).join(' + ') : 'Lyssnar';
    $('micLvl').style.width = Math.min(100, Math.round(Math.sqrt(Listen.level) * 220)) + '%';
  }
  function setMic(on) {
    if (on === Listen.on) return syncMic();
    if (!on) { Listen.stop(); return syncMic(); }
    Sound.unlock();
    Listen.sens = S.micSens / 100;
    Listen.start(Sound.ctx).then(function () {
      syncMic(); toast('Lyssnar på ditt piano. Spela tonerna när de landar.');
    }).catch(function (err) {
      var name = (err && err.name) || 'Error', inFrame = window.self !== window.top, msg;
      if (inFrame) msg = 'Mikrofonen är blockerad i Claudes förhandsvisning. Öppna Fallboard från sin egen webbadress för att använda ditt riktiga piano.';
      else if (name === 'NotAllowedError' || name === 'SecurityError') msg = 'Åtkomst till mikrofonen nekades. På iPad och iPhone: Inställningar, Appar, Safari, Mikrofon, välj Fråga eller Tillåt, ladda sedan om sidan och försök igen.';
      else if (name === 'NoMediaDevices') msg = 'Den här webbläsaren ger ingen åtkomst till mikrofonen här. Öppna sidan i Safari via https.';
      else if (name === 'NotFoundError' || name === 'OverconstrainedError') msg = 'Ingen mikrofon hittades (' + name + ').';
      else if (name === 'NotReadableError' || name === 'AbortError' || name === 'InvalidStateError') msg = 'Mikrofonen är upptagen eller kunde inte starta (' + name + '). Avsluta samtal och appar som spelar in, och försök igen.';
      else msg = 'Mikrofonen kunde inte starta: ' + name + (err && err.message ? ': ' + err.message : '') + '.';
      $('micNote').textContent = msg; toast(msg); syncMic();
    });
  }
  function syncMic() {
    $('micBtn').setAttribute('aria-pressed', Listen.on); $('mic').checked = Listen.on;
    $('hMic').hidden = !Listen.on;
  }

  function judge(n, lat) {
    if (!song || !learning()) return { c: null };
    if (S.wait) {
      var g = P.groups[P.gi];
      var paused = !P.playing && g && P.t <= g.t + 0.05;
      if (g && (P.holding || (P.playing && P.t >= g.t - 0.45 * S.rate) || paused)) {
        if (g.need.has(n)) {
          g.need.delete(n); P.stats.hit++;
          var col;
          g.notes.forEach(function (x) { if (x.n === n) { x.hit = true; col = x.part.role; } });
          if (!g.need.size) {
            P.gi++;
            if (P.holding) { P.holding = false; P.t = g.t; reanchor(0.005); }
            else if (!P.playing) { var nx = P.groups[P.gi]; P.t = nx ? nx.t : g.t; } // step through while paused
          }
          return { c: col === 'L' ? COL.Lhit : COL.Rhit };
        }
        if (P.playing || P.holding) P.stats.wrong++;
        return { c: COL.wrong, wrong: true };
      }
      return { c: null };
    }
    if (!P.playing) return { c: null };
    var win = (lat ? 0.25 : 0.2) * S.rate, t = P.t - (lat || 0) * S.rate, L = P.learned, i = lower(L, t - win, 'start'), best = null;
    for (; i < L.length && L[i].start <= t + win; i++) {
      var x = L[i];
      if (x.n === n && !x.hit && !x.miss && (!best || Math.abs(x.start - t) < Math.abs(best.start - t))) best = x;
    }
    if (best) { best.hit = true; P.stats.hit++; return { c: best.part.role === 'L' ? COL.Lhit : COL.Rhit }; }
    P.stats.wrong++;
    return { c: COL.wrong, wrong: true };
  }

  // ---------- rendering ----------
  var cv = $('cv'), g2 = cv.getContext('2d'), dpr = 1, W = 0, H = 0;
  function layout(lo, hi, w) {
    var whites = 0, n;
    for (n = lo; n <= hi; n++) if (!Midi.isBlack(n)) whites++;
    var ww = w / whites, map = {}, wi = 0;
    for (n = lo; n <= hi; n++) {
      if (!Midi.isBlack(n)) { map[n] = { x: wi * ww, w: ww, b: false }; wi++; }
      else {
        var off = [1, 6].indexOf(n % 12) >= 0 ? -0.08 : [3, 10].indexOf(n % 12) >= 0 ? 0.08 : 0;
        map[n] = { x: wi * ww - ww * 0.3 + off * ww, w: ww * 0.6, b: true };
      }
    }
    return { lo: lo, hi: hi, ww: ww, map: map, whites: whites };
  }
  function resize() {
    var r = $('stage').getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    if (song) lay = layout(P.lo, P.hi, W);
    var tl = $('tlCv'), tr = $('tl').getBoundingClientRect();
    tl.width = Math.round(tr.width * dpr); tl.height = Math.round(tr.height * dpr);
    $('rot').hidden = !(lay && W < 520 && H > W * 0.9 && lay.whites > 21);
  }
  function kbHeight(h, ww) { return Math.max(70, Math.min(h * 0.32, ww * 5.6, 260)); }

  function rr(g, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  // draw falling notes + keyboard. o: {lay,t,rate,zoom,names,learned,pressed,pending,loop,bars,hero}
  function drawStage(g, Wd, Hd, sg, o) {
    var L = o.lay, kbH = kbHeight(Hd, L.ww), hitY = Hd - kbH, t = o.t;
    var win = (2.8 / o.zoom) * o.rate, pps = hitY / win;
    g.fillStyle = COL.lacquer; g.fillRect(0, 0, Wd, Hd);
    // lanes
    for (var n = L.lo; n <= L.hi; n++) {
      var k = L.map[n];
      if (k.b) { g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(k.x, 0, k.w, hitY); }
      else if (n % 12 === 0 || n % 12 === 5) { g.fillStyle = n % 12 === 0 ? 'rgba(246,241,230,.10)' : 'rgba(246,241,230,.05)'; g.fillRect(Math.round(k.x), 0, 1, hitY); }
    }
    // loop shading
    if (o.loop) {
      var ya = hitY - (o.loop.a - t) * pps, yb = hitY - (o.loop.b - t) * pps;
      g.fillStyle = 'rgba(0,0,0,.45)';
      if (yb > 0) g.fillRect(0, 0, Wd, Math.min(yb, hitY));
      if (ya < hitY) g.fillRect(0, Math.max(0, ya), Wd, hitY - Math.max(0, ya));
    }
    // bar lines
    if (o.bars) {
      var bi = Math.max(0, lower(sg.bars, t - 0.01) - 1);
      g.font = '600 12px Figtree, sans-serif'; g.textBaseline = 'bottom';
      for (var i = bi; i < sg.bars.length; i++) {
        var b = sg.bars[i], y = hitY - (b.t - t) * pps;
        if (y < 0) break; if (y > hitY) continue;
        g.fillStyle = 'rgba(246,241,230,.16)'; g.fillRect(0, Math.round(y), Wd, 1);
        if (b.n > 0 && !b.end) { g.fillStyle = 'rgba(246,241,230,.45)'; g.fillText(b.n, 6, y - 2); }
      }
    }
    // notes
    g.save(); g.beginPath(); g.rect(0, 0, Wd, hitY); g.clip();
    var lit = {}, tEnd = t + win;
    sg.parts.forEach(function (p) {
      if (p.drum || p.role === 'M') return;
      var learnedP = o.learned[p.role], hand = p.role === 'R' || p.role === 'L';
      var notes = p.notes, j = lower(notes, t - 12, 'start');
      for (; j < notes.length; j++) {
        var nt = notes[j];
        if (nt.start > tEnd) break;
        if (nt.end < t - 0.05) continue;
        var k = L.map[nt.n]; if (!k) continue;
        if (nt.start <= t + 0.001 && nt.end > t) {
          var cur = lit[nt.n];
          if (!cur || learnedP) lit[nt.n] = { c: hand ? COL[p.role] : 'rgba(246,241,230,.55)', a: learnedP ? 0.55 : 0.4 };
        }
        var y1 = hitY - (nt.start - t) * pps, y0 = hitY - (nt.end - t) * pps;
        var x = k.x + (k.b ? 1 : 2), w = k.w - (k.b ? 2 : 4), h = Math.max(6, y1 - y0 - 1);
        var col;
        if (!hand) col = 'rgba(246,241,230,.22)';
        else if (nt.hit && learnedP) col = COL[p.role + 'hit'];
        else if (nt.miss && learnedP) col = COL.miss;
        else col = k.b ? COL[p.role + 'd'] : COL[p.role];
        g.globalAlpha = hand && !learnedP && !o.hero ? 0.38 : 1;
        g.fillStyle = col; rr(g, x, y1 - h, w, h, Math.min(6, w / 3)); g.fill();
        if (learnedP && o.pending && o.pending.has(nt) ) { g.lineWidth = 2; g.strokeStyle = COL.ivory; g.stroke(); }
        if (o.names && w >= 13 && h >= 15 && hand) {
          g.fillStyle = 'rgba(20,17,13,.85)'; g.font = '700 ' + Math.min(13, w * 0.55) + 'px Figtree, sans-serif';
          g.textAlign = 'center'; g.textBaseline = 'bottom';
          g.fillText(Midi.noteName(nt.n).replace('♯', '♯'), x + w / 2, y1 - 3);
          g.textAlign = 'start';
        }
        g.globalAlpha = 1;
      }
    });
    g.restore();
    // hit line
    var grd = g.createLinearGradient(0, hitY - 18, 0, hitY);
    grd.addColorStop(0, 'rgba(240,97,79,0)'); grd.addColorStop(1, 'rgba(240,97,79,.22)');
    g.fillStyle = grd; g.fillRect(0, hitY - 18, Wd, 18);
    g.fillStyle = '#7d2b22'; g.fillRect(0, hitY - 3, Wd, 3);
    // keyboard
    var pend = {};
    if (o.pending) o.pending.forEach(function (nt) { pend[nt.n] = nt.part.role; });
    function stateFor(n) {
      var pr = o.pressed && o.pressed.get(n);
      if (pr && pr.c) return { c: pr.c, a: 1 };
      if (pr) return { c: '#d8cbb5', a: 1 };
      return lit[n];
    }
    var blackH = kbH * 0.62;
    for (n = L.lo; n <= L.hi; n++) {
      var kk = L.map[n]; if (kk.b) continue;
      var st = stateFor(n);
      g.fillStyle = COL.ivory; rr(g, kk.x + 0.5, hitY, kk.w - 1, kbH - 2, 5); g.fill();
      if (st) { g.globalAlpha = st.a; g.fillStyle = st.c; rr(g, kk.x + 0.5, hitY, kk.w - 1, kbH - 2, 5); g.fill(); g.globalAlpha = 1; }
      if (pend[n]) { g.fillStyle = COL[pend[n]]; g.beginPath(); g.arc(kk.x + kk.w / 2, hitY + kbH - Math.min(18, kk.w * 0.6), Math.min(7, kk.w * 0.28), 0, 7); g.fill(); }
      if (o.names || n % 12 === 0) {
        g.fillStyle = n % 12 === 0 ? 'rgba(20,17,13,.7)' : 'rgba(20,17,13,.45)';
        g.font = '600 ' + Math.max(9, Math.min(12, kk.w * 0.42)) + 'px Figtree, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'bottom';
        var lbl = n % 12 === 0 ? Midi.noteName(n, true) : Midi.noteName(n);
        if (kk.w > 9) g.fillText(lbl, kk.x + kk.w / 2, hitY + kbH - (pend[n] ? Math.min(30, kk.w * 1.1) : 5));
        g.textAlign = 'start';
      }
    }
    var shade = g.createLinearGradient(0, hitY, 0, hitY + 10);
    shade.addColorStop(0, 'rgba(0,0,0,.35)'); shade.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = shade; g.fillRect(0, hitY, Wd, 10);
    for (n = L.lo; n <= L.hi; n++) {
      var bk = L.map[n]; if (!bk.b) continue;
      var bs = stateFor(n);
      g.fillStyle = '#1d1915'; rr(g, bk.x, hitY - 1, bk.w, blackH, 3); g.fill();
      g.fillStyle = '#3a332b'; g.fillRect(bk.x + 2, hitY, bk.w - 4, blackH - 7);
      g.fillStyle = '#2a241e'; g.fillRect(bk.x + 2, hitY + blackH - 8, bk.w - 4, 5);
      if (bs) { g.globalAlpha = bs.a; g.fillStyle = bs.c; rr(g, bk.x + 1, hitY, bk.w - 2, blackH - 2, 3); g.fill(); g.globalAlpha = 1; }
      if (pend[n]) { g.fillStyle = COL[pend[n]]; g.beginPath(); g.arc(bk.x + bk.w / 2, hitY + blackH - 14, Math.min(6, bk.w * 0.3), 0, 7); g.fill(); }
    }
    return { hitY: hitY, kbH: kbH, blackH: blackH };
  }

  var geo = null;
  function draw() {
    if (!song || !lay) return;
    g2.setTransform(dpr, 0, 0, dpr, 0, 0);
    var g = S.wait && learning() ? P.groups[P.gi] : null;
    var pending = null;
    if (g && (P.holding || P.t >= g.t - 0.6 * S.rate)) pending = new Set(g.notes.filter(function (n) { return g.need.has(n.n); }));
    geo = drawStage(g2, W, H, song, {
      lay: lay, t: P.t, rate: S.rate, zoom: S.zoom / 100, names: S.names, learned: learning() ? learnedRoles() : { R: true, L: true }, pressed: P.pressed,
      pending: pending, loop: S.loop ? { a: S.loopA, b: S.loopB } : null, bars: true
    });
    // prompt
    var pr = $('prompt');
    if (P.holding && g) {
      var names = [];
      g.notes.forEach(function (n) { if (g.need.has(n.n)) names.push(Midi.noteName(n.n, true)); });
      pr.textContent = 'Spela ' + names.filter(function (v, i, a) { return a.indexOf(v) === i; }).join(' + ');
      var kx = 0, kc = 0;
      g.notes.forEach(function (n) { if (g.need.has(n.n) && lay.map[n.n]) { kx += lay.map[n.n].x + lay.map[n.n].w / 2; kc++; } });
      kx = kc ? kx / kc : W / 2;
      pr.style.left = (kx > W / 2 ? W * 0.25 : W * 0.75) + 'px';
      pr.style.top = Math.max(40, geo.hitY - 64) + 'px'; pr.hidden = false;
    } else pr.hidden = true;
    // HUD
    var bi = Math.max(0, lower(song.bars, P.t + 1e-4) - 1), bar = song.bars[bi];
    $('hBar').textContent = (bar && bar.n ? 'Takt ' + bar.n + ' av ' + (song.bars.length - 1) : 'Upptakt') + ' · ' + fmtTime(P.t / S.rate) + ' / ' + fmtTime(song.duration / S.rate);
    var acc = accuracy();
    $('hAcc').hidden = !(learning() && acc != null);
    if (acc != null) $('hAcc').textContent = acc + ' % rätt';
    drawTimeline();
  }
  function drawTimeline() {
    var c = $('tlCv'), g = c.getContext('2d'), w = c.width / dpr, h = c.height / dpr, d = song.duration || 1;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#0e0c09'; g.fillRect(0, 0, w, h);
    if (!song.dens) {
      song.dens = song.bars.slice(0, -1).map(function (b, i) {
        var e = song.bars[i + 1].t, c2 = 0;
        song.parts.forEach(function (p) { if (!p.drum && p.role !== 'B') p.notes.forEach(function (n) { if (n.start >= b.t && n.start < e) c2++; }); });
        return c2 / Math.max(0.2, e - b.t);
      });
      song.densMax = Math.max.apply(null, song.dens.concat([1]));
    }
    var px = P.t / d * w;
    song.dens.forEach(function (v, i) {
      var x0 = song.bars[i].t / d * w, x1 = song.bars[i + 1].t / d * w, bh = (v / song.densMax) * (h - 10);
      g.fillStyle = song.bars[i].t < P.t ? 'rgba(240,97,79,.55)' : 'rgba(246,241,230,.22)';
      g.fillRect(x0, h - bh - 2, Math.max(1, x1 - x0 - (x1 - x0 > 3 ? 1 : 0)), bh);
    });
    if (S.loop) {
      var xa = S.loopA / d * w, xb = S.loopB / d * w;
      g.fillStyle = 'rgba(246,241,230,.16)'; g.fillRect(xa, 0, xb - xa, h);
      g.fillStyle = COL.ivory;
      [xa, xb].forEach(function (x, i) { rr(g, x - (i ? 8 : 0), 2, 8, h - 4, 3); g.fill(); });
    }
    g.fillStyle = COL.ivory; g.fillRect(px - 1, 0, 2, h);
  }

  function frame() {
    if (song && !$('player').hidden) { tick(); micFrame(); draw(); }
    requestAnimationFrame(frame);
  }

  // ---------- hero preview ----------
  var heroRun = true, heroSong = null, heroCv = $('heroCv'), heroLay = null;
  function heroFrame(ts) {
    if (!heroRun) return;
    if (heroSong && !document.hidden) {
      var r = heroCv.getBoundingClientRect(), d = Math.min(window.devicePixelRatio || 1, 2);
      if (heroCv.width !== Math.round(r.width * d) || heroCv.height !== Math.round(r.height * d)) { heroCv.width = Math.round(r.width * d); heroCv.height = Math.round(r.height * d); heroLay = null; }
      if (!heroLay) heroLay = layout(43 - 7, 83, r.width);
      var g = heroCv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0);
      var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      var t = reduce ? 6.2 : (ts / 1000 * 0.85) % (heroSong.duration * 0.5);
      drawStage(g, r.width, r.height, heroSong, { lay: heroLay, t: t, rate: 1, zoom: 1, names: false, learned: { R: true, L: true }, pressed: null, pending: null, bars: false, hero: true });
      if (reduce) return;
    }
    requestAnimationFrame(heroFrame);
  }

  // ---------- UI sync ----------
  var HL = { R: 'Höger', L: 'Vänster', B: 'Båda', N: 'Lyssna' };
  function syncPlay() {
    $('playIco').innerHTML = P.playing ? '<path d="M7 5h4v14H7zM13 5h4v14h-4z"/>' : '<path d="M8 5v14l11-7z"/>';
    $('play').setAttribute('aria-label', P.playing ? 'Pausa' : 'Spela');
  }
  function syncUI() {
    var pct = Math.round(S.rate * 100) + '%';
    $('tempoOut').textContent = pct; $('rate').value = Math.round(S.rate * 100); $('rateOut').textContent = pct;
    $('waitBtn').setAttribute('aria-pressed', S.wait); $('loopBtn').setAttribute('aria-pressed', S.loop); $('metroBtn').setAttribute('aria-pressed', S.metro);
    $('handsLbl').textContent = HL[S.hands];
    Array.prototype.forEach.call($('handsSeg').children, function (b) { b.setAttribute('aria-pressed', b.dataset.h === S.hands); });
    ['wait', 'loop', 'metro', 'countIn', 'backing', 'band', 'guide', 'names', 'speedUp'].forEach(function (k) { $(k).checked = !!S[k]; });
    ['metroVol', 'backVol', 'drumVol'].forEach(function (k) { $(k).value = S[k]; $(k + 'Out').textContent = S[k]; });
    $('zoom').value = S.zoom; $('zoomOut').textContent = S.zoom + '%';
    $('micSens').value = S.micSens; $('micSensOut').textContent = S.micSens;
    var mode = S.hands === 'N' ? 'Lyssnar' : (S.hands === 'B' ? 'Båda händerna' : HL[S.hands] + ' hand') + (S.wait ? ' · vänteläge' : '');
    $('hMode').textContent = mode + ' · ' + pct;
    $('hMode').className = 'pill' + (S.hands === 'R' ? ' r' : S.hands === 'L' ? ' l' : '');
    syncPlay();
  }
  function applyVolumes() {
    if (!Sound.ctx) return;
    Sound.setVolume('me', 1);
    Sound.setVolume('guide', 0.45);
    Sound.setVolume('backing', S.hands === 'N' ? Math.max(0.6, S.backVol / 100) : S.backVol / 100);
    Sound.setVolume('drums', S.drumVol / 100);
    Sound.setVolume('click', S.metroVol / 100);
  }
  function saveSettings() { var c = Object.assign({}, S); delete c.loopA; delete c.loopB; delete c.loop; save('fb.s', c); }
  function setRate(r) {
    r = Math.max(0.2, Math.min(1.5, Math.round(r * 100) / 100));
    if (P.playing && !P.holding && !P.countUntil) { P.anchorSong = P.t; P.anchorCtx = Sound.ctx.currentTime; }
    S.rate = r; syncUI(); saveSettings();
  }
  function setDefaultLoop(t, force) {
    if (!force && S.loopB > S.loopA) return;
    var bars = song.bars, i = Math.max(0, lower(bars, t + 1e-4) - 1);
    if (bars[i] && bars[i].n === 0 && bars[i + 1]) i++;
    var j = Math.min(bars.length - 1, i + 4);
    S.loopA = bars[i].t; S.loopB = bars[j].t;
  }
  function toggleLoop(on) {
    S.loop = on;
    if (on) {
      setDefaultLoop(P.t, false);
      if (P.t < S.loopA || P.t >= S.loopB) seek(S.loopA);
      toast('Loopar takt ' + barNum(S.loopA) + '–' + (barNum(S.loopB) - 1) + '. Dra i handtagen för att ändra.');
    }
    syncUI(); buildEvents();
  }
  function barNum(t) { var i = lower(song.bars, t - 1e-4); return song.bars[i] ? song.bars[i].n : 0; }

  // ----- learn the melody instead of the piano part -----
  // song.melody: a non-piano part that carries the tune; song.orig: the roles the parser chose.
  function setupMelody(s) {
    if (!s.orig) s.orig = s.parts.map(function (p) { return p.role; });
    if (s.melody === undefined) {
      var m = Midi.findMelody(s);
      s.melody = m && s.orig[m.id] === 'B' ? m : null;
    }
  }
  function learnMode() { return song && song.melody && song.parts[song.melody.id].role === 'R' && song.orig[song.melody.id] !== 'R' ? 'melody' : 'piano'; }
  function setLearn(mode, quiet) {
    if (!song || !song.melody) return;
    var m = song.melody.id;
    song.parts.forEach(function (p, i) {
      var o = song.orig[i];
      p.role = mode === 'melody' ? (i === m ? 'R' : o === 'R' ? 'B' : o) : o;
    });
    // the piano's right hand becomes backing with a piano sound; the melody's own sound is replaced by your piano
    learnPref[entry.id] = mode; if (mode === 'piano') delete learnPref[entry.id]; save('fb.learn', learnPref);
    if (!quiet) { rebuild(); renderTracks(); syncLearn(); if (!$('intro').hidden) showIntro(); }
  }
  function melodyLabel() {
    var p = song.melody; if (!p) return '';
    var n = (p.name || '').replace(/^[:\s]+/, '').trim();
    if (/melod|tune|theme|tema/i.test(n)) return '';
    return n && !/^(part|stämma) \d+$/i.test(n) ? n : svInst(p.inst);
  }
  function syncLearn() {
    var show = !!(song && song.melody), mode = learnMode();
    $('learnBox').hidden = !show;
    if (!show) return;
    $('learnMel').textContent = melodyLabel() ? 'Melodin (' + melodyLabel() + ')' : 'Melodin';
    Array.prototype.forEach.call($('learnSeg').children, function (b) { b.setAttribute('aria-pressed', b.dataset.l === mode); });
  }

  function renderTracks() {
    var opts = [['R', 'Höger hand'], ['L', 'Vänster hand'], ['B', 'Komp'], ['M', 'Tyst']];
    $('tracks').innerHTML = song.parts.map(function (p) {
      return '<div class="trk"><div><b>' + esc(p.name) + '</b><small>' + (p.drum ? 'Trummor' : svInst(p.inst)) + ' · ' + p.notes.length + ' toner' + (p.drum ? '' : ' · ' + Midi.noteName(p.lo, true) + '–' + Midi.noteName(p.hi, true)) + '</small></div>' +
        '<select data-part="' + p.id + '" aria-label="Roll för ' + esc(p.name) + '">' + opts.map(function (o) { return '<option value="' + o[0] + '"' + (p.role === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>';
    }).join('');
  }

  // ---------- events ----------
  $('chips').addEventListener('click', function (e) { var b = e.target.closest('.chip'); if (!b) return; filter = b.dataset.f; shown = 60; renderChips(); renderLib(); });
  var qT;
  $('q').addEventListener('focus', function () { loadCatalog().catch(function () { }); });
  $('q').addEventListener('input', function () {
    clearTimeout(qT); qT = setTimeout(function () { query = $('q').value; shown = 60; renderLib(); }, 160);
    clearTimeout(bmT); bmT = setTimeout(function () { bmSearch($('q').value); bmRender(); }, 700);
  });
  $('q').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(bmT); query = $('q').value; bmSearch(query); renderLib(); $('q').blur(); } if (e.key === 'Escape') { $('q').value = ''; query = ''; renderLib(); } });
  $('q').addEventListener('search', function () { if (!$('q').value && query) { query = ''; renderLib(); } });
  $('songs').addEventListener('click', function (e) {
    if (e.target.closest('#moreBtn')) { shown += 60; renderLib(); return; }
    var bmb = e.target.closest('[data-bm]');
    if (bmb) {
      if (bmb.dataset.bm === 'more') bmMore();
      else if (bmb.dataset.bm === 'all') { BM.all = !BM.all; bmRender(); }
      else if (bmb.dataset.bm === 'retry') { if (BM.page < 0) { var q0 = BM.q; BM = null; bmSearch(q0); } else bmMore(); bmRender(); }
      return;
    }
    var del = e.target.closest('[data-del]');
    if (del) { e.stopPropagation(); myFiles = myFiles.filter(function (f) { return f.id !== del.dataset.del; }); save('fb.files', myFiles); renderLib(); return; }
    var c = e.target.closest('.card'); if (!c) return;
    var en = allEntries().filter(function (x) { return x.id === c.dataset.id; })[0];
    if (en) { Sound.unlock(); openSong(en); }
  });
  $('startBtn').addEventListener('click', function () { Sound.unlock(); openSong(LIB.filter(function (e) { return e.id === 'bach-minuet-g'; })[0] || LIB[0]); });
  $('file').addEventListener('change', function (e) {
    var f = e.target.files[0]; if (!f) return;
    Sound.unlock();
    f.arrayBuffer().then(function (buf) {
      try { Midi.build(Midi.parse(buf), {}); } catch (err) { toast('Filen är ingen MIDI-fil'); return; }
      var en = { id: 'file-' + Date.now(), name: f.name.replace(/\.midi?$/i, ''), data: bufToB64(buf) };
      myFiles.unshift(en); save('fb.files', myFiles.slice(0, 20));
      openSong({ id: en.id, title: en.name, composer: 'Din MIDI-fil', level: 0, cat: 'mine', data: en.data, sub: '' });
    });
    e.target.value = '';
  });
  $('back').addEventListener('click', closePlayer);
  $('play').addEventListener('click', togglePlay);
  $('restart').addEventListener('click', function () { seek(S.loop ? S.loopA : 0); });
  $('slower').addEventListener('click', function () { setRate(S.rate - 0.05); });
  $('faster').addEventListener('click', function () { setRate(S.rate + 0.05); });
  $('waitBtn').addEventListener('click', function () { S.wait = !S.wait; P.holding = false; if (P.playing) reanchor(0.01); resetFrom(P.t); syncUI(); rebuild(); });
  $('loopBtn').addEventListener('click', function () { toggleLoop(!S.loop); });
  $('metroBtn').addEventListener('click', function () { S.metro = !S.metro; syncUI(); rebuild(); });
  $('handsBtn').addEventListener('click', function () { var o = ['R', 'L', 'B', 'N']; setHands(o[(o.indexOf(S.hands) + 1) % 4]); });
  function setHands(h) { S.hands = h; step = null; syncUI(); rebuild(); toast(h === 'N' ? 'Lyssna: allt spelas' : 'Du spelar: ' + (h === 'B' ? 'båda händerna' : HL[h].toLowerCase() + ' hand')); }
  $('handsSeg').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) setHands(b.dataset.h); });
  $('setBtn').addEventListener('click', function () { $('sheet').classList.toggle('open'); });
  $('sheetClose').addEventListener('click', function () { $('sheet').classList.remove('open'); });
  $('planBtn').addEventListener('click', function () { $('sheet').classList.remove('open'); showIntro(); });
  $('rate').addEventListener('input', function (e) { setRate(e.target.value / 100); });
  ['metroVol', 'backVol', 'drumVol', 'zoom'].forEach(function (k) { $(k).addEventListener('input', function (e) { S[k] = +e.target.value; syncUI(); applyVolumes(); saveSettings(); }); });
  ['wait', 'metro', 'countIn', 'backing', 'band', 'guide', 'names', 'speedUp'].forEach(function (k) {
    $(k).addEventListener('change', function (e) { S[k] = e.target.checked; if (k === 'wait') { P.holding = false; if (P.playing) reanchor(0.01); } syncUI(); rebuild(); });
  });
  $('loop').addEventListener('change', function (e) { toggleLoop(e.target.checked); });
  $('tracks').addEventListener('change', function (e) {
    var sel = e.target.closest('select'); if (!sel) return;
    song.parts[+sel.dataset.part].role = sel.value; rebuild(); syncLearn();
  });
  $('learnSeg').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) setLearn(b.dataset.l); });
  $('intro').addEventListener('click', function (e) {
    var lb = e.target.closest('[data-l]');
    if (lb) { setLearn(lb.dataset.l); return; }
    var b = e.target.closest('[data-step]');
    if (b) applyStep(+b.dataset.step);
    else if (e.target === $('intro')) $('intro').hidden = true;
  });
  $('rAgain').addEventListener('click', function () { $('result').hidden = true; seek(S.loop ? S.loopA : 0); play(); });
  $('rNext').addEventListener('click', function () { var n = nextStep(); if (n != null) applyStep(n); });
  $('rPlan').addEventListener('click', function () { $('result').hidden = true; showIntro(); });

  // timeline
  var tlDrag = null;
  function tlAt(e) { var r = $('tl').getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * song.duration; }
  function snapBar(t) { var i = Math.max(0, lower(song.bars, t + 1e-4) - 1); var a = song.bars[i], b = song.bars[i + 1]; return b && (t - a.t) > (b.t - a.t) / 2 ? b.t : a.t; }
  $('tl').addEventListener('pointerdown', function (e) {
    if (!song) return;
    $('tl').setPointerCapture(e.pointerId);
    var t = tlAt(e), r = $('tl').getBoundingClientRect(), px = (t / song.duration) * r.width;
    tlDrag = 'seek';
    if (S.loop) {
      var xa = S.loopA / song.duration * r.width, xb = S.loopB / song.duration * r.width;
      if (Math.abs(px - xa) < 22 && Math.abs(px - xa) <= Math.abs(px - xb)) tlDrag = 'A';
      else if (Math.abs(px - xb) < 22) tlDrag = 'B';
    }
    tlMove(e);
  });
  function tlMove(e) {
    if (!tlDrag) return;
    var t = tlAt(e);
    if (tlDrag === 'seek') { var s = Math.max(0, lower(song.bars, t + 1e-4) - 1); seek(song.bars[s].t); if (S.loop && (P.t < S.loopA || P.t >= S.loopB)) { S.loop = false; syncUI(); buildEvents(); } }
    else {
      var st = snapBar(t);
      if (tlDrag === 'A') S.loopA = Math.min(st, S.loopB - 0.2);
      else S.loopB = Math.max(st, S.loopA + 0.2);
      if (S.loopB <= S.loopA) S.loopB = song.bars[Math.min(song.bars.length - 1, lower(song.bars, S.loopA + 1e-4))].t;
      if (P.t < S.loopA || P.t >= S.loopB) seek(S.loopA);
    }
  }
  $('tl').addEventListener('pointermove', tlMove);
  ['pointerup', 'pointercancel'].forEach(function (n) { $('tl').addEventListener(n, function () { if (tlDrag === 'A' || tlDrag === 'B') toast('Loopar takt ' + barNum(S.loopA) + '–' + (barNum(S.loopB) - 1)); tlDrag = null; }); });

  // keyboard + notes area touch
  var ptrs = new Map();
  function keyAt(x, y) {
    if (!geo || !lay || y < geo.hitY) return null;
    if (y < geo.hitY + geo.blackH) for (var n = lay.lo; n <= lay.hi; n++) { var k = lay.map[n]; if (k.b && x >= k.x && x < k.x + k.w) return n; }
    for (var m = lay.lo; m <= lay.hi; m++) { var w = lay.map[m]; if (!w.b && x >= w.x && x < w.x + w.w) return m; }
    return null;
  }
  function pos(e) { var r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  cv.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    var p = pos(e);
    if ($('sheet').classList.contains('open')) { $('sheet').classList.remove('open'); if (!geo || p.y < geo.hitY) return; }
    var k = keyAt(p.x, p.y);
    try { cv.setPointerCapture(e.pointerId); } catch (err) { }
    if (k != null) { ptrs.set(e.pointerId, { k: k }); press(k, 70 + Math.round(40 * Math.min(1, (p.y - geo.hitY) / geo.kbH))); }
    else ptrs.set(e.pointerId, { area: true, y: p.y, t: P.t, moved: false });
  });
  cv.addEventListener('pointermove', function (e) {
    var s = ptrs.get(e.pointerId); if (!s) return;
    var p = pos(e);
    if (s.area) {
      if (Math.abs(p.y - s.y) > 8) s.moved = true;
      if (s.moved && !P.playing && song) {
        var win = (2.8 / (S.zoom / 100)) * S.rate, pps = geo.hitY / win;
        seek(s.t + (p.y - s.y) / pps);
      }
      return;
    }
    var k = keyAt(p.x, Math.max(p.y, geo.hitY));
    if (k != null && k !== s.k) { release(s.k); s.k = k; press(k, 80); }
  });
  function up(e) {
    var s = ptrs.get(e.pointerId); if (!s) return;
    ptrs.delete(e.pointerId);
    if (s.area) { if (!s.moved) togglePlay(); return; }
    release(s.k);
  }
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  var QW = 'awsedftgyhujkolp;\'';
  var qDown = {};
  document.addEventListener('keydown', function (e) {
    if ($('player').hidden || e.metaKey || e.ctrlKey || /input|select|textarea/i.test(e.target.tagName)) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); return; }
    var i = QW.indexOf(e.key.toLowerCase());
    if (i >= 0 && !qDown[e.key]) { qDown[e.key] = 1; press(60 + i, 96); }
  });
  document.addEventListener('keyup', function (e) {
    var i = QW.indexOf(e.key.toLowerCase());
    if (i >= 0) { delete qDown[e.key]; release(60 + i); }
  });

  $('micBtn').addEventListener('click', function () { setMic(!Listen.on); });
  $('mic').addEventListener('change', function (e) { setMic(e.target.checked); });
  $('micSens').addEventListener('input', function (e) { S.micSens = +e.target.value; Listen.sens = S.micSens / 100; $('micSensOut').textContent = S.micSens; saveSettings(); });

  $('midiBtn').addEventListener('click', function () {
    if (!navigator.requestMIDIAccess) { $('midiNote').textContent = 'Den här webbläsaren saknar Web MIDI. Safari på iPad och iPhone har det inte, så använd tangenterna på skärmen; Chrome eller Edge på en dator eller Android-surfplatta kan använda ett MIDI-keyboard via USB eller Bluetooth.'; return; }
    navigator.requestMIDIAccess().then(function (acc) {
      var n = 0;
      acc.inputs.forEach(function (inp) {
        n++;
        inp.onmidimessage = function (m) {
          var d = m.data, ty = d[0] & 0xf0;
          if (ty === 0x90 && d[2] > 0) press(d[1], d[2]);
          else if (ty === 0x80 || (ty === 0x90 && d[2] === 0)) release(d[1]);
        };
      });
      $('midiNote').textContent = n ? 'Ansluten: ' + n + (n > 1 ? ' MIDI-ingångar' : ' MIDI-ingång') + '. Spela på ditt keyboard.' : 'Inget MIDI-keyboard hittades. Anslut det och tryck igen.';
    }).catch(function () { $('midiNote').textContent = 'MIDI-åtkomst blockerades i den här vyn. Öppna appen i en egen webbläsarflik för att använda ett MIDI-keyboard.'; });
  });

  var ro = new ResizeObserver(function () { if (!$('player').hidden) resize(); });
  ro.observe($('stage'));
  document.addEventListener('visibilitychange', function () { if (document.hidden) pause(); });

  // piano samples
  var pianoStarted = false;
  function startPianoLoad() {
    if (pianoStarted) return; pianoStarted = true;
    var el = $('loading'); el.hidden = false; el.textContent = 'Laddar piano…';
    Sound.loadPiano('piano/', function (a, b) { el.textContent = 'Laddar piano ' + Math.round(100 * a / b) + ' %'; })
      .then(function () { el.hidden = true; applyVolumes(); });
  }

  window.__fallboard = { range: function () { return [P.lo, P.hi]; }, progress: function () { return { gi: P.gi, hit: P.stats.hit, wrong: P.stats.wrong, t: P.t }; }, events: function () { var c = {}; P.events.forEach(function (e) { var k = e.k + (e.inst || e.d || '') + (e.bus ? '@' + e.bus : ''); c[k] = (c[k] || 0) + 1; }); return c; } }; // read-only, for testing

  // hot reload state
  var hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(function () { return { id: entry && entry.id, t: P.t }; });

  // ---------- boot ----------
  function boot(data) {
    renderChips();
    fetch('songs/library.json').then(function (r) { return r.json(); }).then(function (lib) {
      LIB = lib;
      renderLib();
      var hero = LIB.filter(function (e) { return e.id === 'bach-minuet-g'; })[0];
      if (hero) fetchSong(hero).then(function (s) { heroSong = s; requestAnimationFrame(heroFrame); });
      if (data && data.id) {
        var en = allEntries().filter(function (x) { return x.id === data.id; })[0];
        if (en) openSong(en, { keep: true, t: data.t });
      }
    }).catch(function () { $('songs').innerHTML = '<p class="empty">The song list could not load.</p>'; });
    requestAnimationFrame(frame);
  }
  if (hot && hot.ready) hot.ready(boot); else boot(hot && hot.data);
})();
