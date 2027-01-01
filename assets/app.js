/* שיעורי הרב אב״י לוריא: נגן אחד לכל האתר, דפדוף בין שיעורים, זיכרון מקום, חיפוש.
   המעבר בין עמודים מחליף רק את תוכן <main>, ולכן ההאזנה לא נקטעת. */
(function () {
  'use strict';

  var LIST = window.LURIA || [];
  var LS = { pos: 'luria:pos:', done: 'luria:done:', now: 'luria:now', rate: 'luria:rate', auto: 'luria:auto', zoom: 'luria:zoom' };
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  };
  var page = document.getElementById('page');
  var live = document.getElementById('live');
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var calm = window.matchMedia('(prefers-reduced-motion:reduce)');

  function fmt(sec) {
    sec = isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
    var p = function (n) { return String(n).padStart(2, '0'); };
    var h = Math.floor(sec / 3600);
    return h ? h + ':' + p(Math.floor(sec / 60) % 60) + ':' + p(sec % 60) : Math.floor(sec / 60) + ':' + p(sec % 60);
  }
  function indexOf(id) { for (var i = 0; i < LIST.length; i++) if (LIST[i].id === id) return i; return -1; }
  function neighbor(id, dir) {
    var i = indexOf(id);
    if (i < 0) return null;
    for (i += dir; LIST[i]; i += dir) if (LIST[i].src) return LIST[i];
    return null;
  }
  function savedPos(id) { return parseFloat(store.get(LS.pos + id, '0')) || 0; }

  /* ================================================================ הנגן */
  var A = new Audio();
  A.preload = 'metadata';
  var CUR = null;       // הרשומה הטעונה מתוך LIST
  var loaded = false;   // האם הקובץ עצמו כבר נטען
  var lastSave = 0;
  var failed = false;
  var RATES = [1, 1.25, 1.5, 1.75, 2, 0.75];
  var rate = parseFloat(store.get(LS.rate, '1')) || 1;
  var auto = store.get(LS.auto, '1') === '1';

  function remember() {
    if (!CUR) return;
    if (loaded && A.readyState > 0) store.set(LS.pos + CUR.id, String(A.currentTime));
    store.set(LS.now, JSON.stringify({ id: CUR.id }));
  }
  function choose(item) {
    if (CUR && CUR.id === item.id) return;
    if (CUR) { remember(); A.pause(); }
    CUR = item; loaded = false; failed = false; lastSave = 0;
  }
  /* מופעל ישירות מתוך הלחיצה, כדי שהדפדפן יאפשר השמעה */
  function play(item) {
    if (item) choose(item);
    if (!CUR || !CUR.src) return;
    if (!loaded || failed) {
      var at = savedPos(CUR.id);
      var mine = CUR.id;
      loaded = true; failed = false;
      A.src = CUR.src;
      A.addEventListener('loadedmetadata', function () {
        if (CUR.id === mine && at > 5 && at < A.duration - 10) A.currentTime = at;
      }, { once: true });
    }
    A.defaultPlaybackRate = A.playbackRate = rate;
    var p = A.play();
    if (p && p.catch) p.catch(sync);
    media();
    sync();
  }
  function toggle() { if (A.paused) play(); else A.pause(); }
  function total() { return loaded && isFinite(A.duration) ? A.duration : (CUR ? CUR.dur : 0); }
  function where() { return loaded && A.readyState > 0 ? A.currentTime : (CUR ? savedPos(CUR.id) : 0); }
  function seekTo(t) {
    if (!CUR) return;
    t = Math.max(0, Math.min(total() - 1, t));
    if (loaded && A.readyState > 0) A.currentTime = t;
    store.set(LS.pos + CUR.id, String(t));
    sync();
  }

  A.addEventListener('timeupdate', function () {
    sync();
    if (Math.abs(A.currentTime - lastSave) >= 4) { lastSave = A.currentTime; remember(); }
  });
  ['play', 'pause', 'loadedmetadata'].forEach(function (e) { A.addEventListener(e, function () { remember(); sync(); }); });
  A.addEventListener('error', function () {
    if (!loaded) return;
    failed = true;
    say('ההקלטה לא נטענה. בדקו את החיבור ולחצו שוב על ניגון.');
    sync();
  });
  A.addEventListener('ended', function () {
    var was = CUR;
    store.set(LS.done + was.id, '1');
    store.set(LS.pos + was.id, '0');
    var n = auto && neighbor(was.id, 1);
    if (!n) { sync(); return; }
    A.currentTime = 0;
    var here = viewing() === was.id;
    play(n);
    if (here) go(n.href, { dir: 1 });
  });
  window.addEventListener('pagehide', remember);

  function media() {
    if (!('mediaSession' in navigator) || !window.MediaMetadata) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: CUR.title, artist: 'הרב אב״י לוריא', album: CUR.sub,
      artwork: [{ src: '/assets/img/rav-about.webp', sizes: '620x620', type: 'image/webp' }],
    });
    var set = function (k, f) { try { navigator.mediaSession.setActionHandler(k, f); } catch (e) {} };
    set('play', function () { play(); });
    set('pause', function () { A.pause(); });
    set('seekbackward', function () { seekTo(where() - 15); });
    set('seekforward', function () { seekTo(where() + 15); });
    set('previoustrack', neighbor(CUR.id, -1) ? function () { turn(-1); } : null);
    set('nexttrack', neighbor(CUR.id, 1) ? function () { turn(1); } : null);
  }
  /* השיעור הבא/הקודם ממסך הנעילה או מהנגן המלווה */
  function turn(dir) {
    var n = CUR && neighbor(CUR.id, dir);
    if (!n) return;
    var here = viewing() === CUR.id;
    play(n);
    if (here) go(n.href, { dir: dir });
  }

  /* ---------------- נגן מלווה ---------------- */
  var mini = document.createElement('section');
  mini.className = 'mini';
  mini.hidden = true;
  mini.setAttribute('aria-label', 'נגן');
  var ic = function (d, c) { return '<svg viewBox="0 0 24 24" aria-hidden="true"' + (c ? ' class="' + c + '"' : '') + '><path d="' + d + '"/></svg>'; };
  mini.innerHTML =
    '<div class="mini-seek"><i></i><input type="range" min="0" max="1000" value="0" aria-label="מיקום בהקלטה"></div>' +
    '<div class="mini-in">' +
    '<button type="button" data-mini="toggle" aria-label="ניגון">' + ic('M7.5 4.6v14.8L19.6 12z', 'ic-play') + ic('M6.5 5h4v14h-4zM13.5 5h4v14h-4z', 'ic-pause') + '</button>' +
    '<a class="mini-t" href="/"><b></b><span></span></a>' +
    '<button type="button" data-mini="prev" aria-label="השיעור הקודם">' + ic('M6 5.2v13.6l9.6-6.8zM16.6 5.2h2v13.6h-2z') + '</button>' +
    '<button type="button" data-mini="next" aria-label="השיעור הבא">' + ic('M18 5.2v13.6L8.4 12zM5.4 5.2h2v13.6h-2z') + '</button>' +
    '<button type="button" data-mini="close" aria-label="סגירת הנגן">' + ic('M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z') + '</button></div>';
  document.body.appendChild(mini);
  var mRange = $('input', mini);
  mRange.addEventListener('input', function () { seekTo((mRange.value / 1000) * total()); });
  mini.addEventListener('click', function (e) {
    var b = e.target.closest('[data-mini]');
    if (!b) return;
    var k = b.getAttribute('data-mini');
    if (k === 'toggle') toggle();
    if (k === 'next') turn(1);
    if (k === 'prev') turn(-1);
    if (k === 'close') {
      A.pause(); remember(); CUR = null; loaded = false;
      try { localStorage.removeItem(LS.now); } catch (x) {}
      sync();
      page.focus({ preventScroll: true });
    }
  });

  /* ---------------- סנכרון תצוגה ---------------- */
  var boxVisible = true;
  function box() { return $('[data-player]', page); }
  function viewing() { var b = $('[data-player]:not([data-hero])', page); return b ? b.getAttribute('data-id') : null; }
  function paint(range, coil, cur, dur) {
    var p = dur ? Math.min(1, cur / dur) : 0;
    if (range) {
      range.value = String(Math.round(p * 1000));
      range.setAttribute('aria-valuetext', fmt(cur) + ' מתוך ' + fmt(dur));
    }
    if (coil) coil.style.setProperty('--p', (p * 100).toFixed(2) + '%');
  }
  function sync() {
    var on = !A.paused && !!CUR;
    var b = box();
    var mine = false;
    if (b) {
      var id = b.getAttribute('data-id');
      mine = !!CUR && CUR.id === id;
      var t = mine ? where() : savedPos(id);
      var d = mine ? total() : parseFloat(b.getAttribute('data-dur')) || 0;
      b.classList.toggle('playing', mine && on);
      paint($('[data-act=seek]', b), $('.coil', b), t, d);
      var c = $('[data-cur]', b), e = $('[data-tot]', b), pb = $('[data-act=toggle]', b);
      if (c) c.textContent = fmt(t);
      if (e && d) e.textContent = fmt(d);
      if (pb) pb.setAttribute('aria-label', mine && on ? 'השהיה' : 'ניגון');
      var r = $('[data-rate]', b), au = $('[data-act=auto]', b), li = $('[data-act=listened]', b);
      if (r) { r.textContent = rate + '×'; r.parentNode.setAttribute('aria-label', 'מהירות השמעה ' + rate + '×'); }
      if (au) au.setAttribute('aria-pressed', String(auto));
      if (li) li.setAttribute('aria-pressed', String(store.get(LS.done + id, '') === '1'));
    }
    var show = !!CUR && !(mine && boxVisible);
    mini.hidden = !show;
    document.documentElement.classList.toggle('has-mini', show);
    if (show) {
      mini.classList.toggle('playing', on);
      $('[data-mini=toggle]', mini).setAttribute('aria-label', on ? 'השהיה' : 'ניגון');
      $('.mini-t b', mini).textContent = CUR.title;
      $('.mini-t span', mini).textContent = fmt(where()) + ' מתוך ' + fmt(total());
      $('.mini-t', mini).setAttribute('href', CUR.href);
      $('[data-mini=prev]', mini).disabled = !neighbor(CUR.id, -1);
      $('[data-mini=next]', mini).disabled = !neighbor(CUR.id, 1);
      paint(mRange, $('.mini-seek i', mini), where(), total());
    }
  }
  function say(t) { if (live) { live.textContent = ''; setTimeout(function () { live.textContent = t; }, 30); } }

  /* ================================================================ עמוד */
  var watcher = null;
  var deck = null;

  function setup() {
    var b = box();
    boxVisible = true;
    if (watcher) watcher.disconnect();

    /* בכניסה: ממשיכים מהשיעור האחרון ששמעו */
    if (b && b.hasAttribute('data-hero')) {
      if (CUR) {
        b.setAttribute('data-id', CUR.id);
        b.setAttribute('data-src', CUR.src);
        b.setAttribute('data-dur', CUR.dur);
        $('[data-hero-t]', b).textContent = CUR.title;
        $('[data-hero-k]', b).textContent = 'להמשיך מהמקום שבו עצרתם';
        $('.listen-t', b).setAttribute('href', CUR.href);
      }
    }
    if (b && 'IntersectionObserver' in window) {
      var target = $('.sheet-ctl', b) || b;
      watcher = new IntersectionObserver(function (en) { boxVisible = en[en.length - 1].isIntersecting; sync(); }, { rootMargin: '-60px 0px 0px 0px' });
      watcher.observe(target);
    }
    if (b) {
      var range = $('[data-act=seek]', b);
      if (range) range.addEventListener('input', function () {
        var it = LIST[indexOf(b.getAttribute('data-id'))];
        if (!it) return;
        if (!CUR || CUR.id !== it.id) {
          store.set(LS.pos + it.id, String((range.value / 1000) * it.dur));
          sync();
        } else seekTo((range.value / 1000) * total());
      });
    }

    marks();
    schedule();
    search();
    zoom(0);
    deck = $('[data-deck]', page);
    if (deck) deckSetup(deck);
    sync();
    window.dispatchEvent(new Event('luria:page'));
  }

  /* ---------------- מה כבר שמעתם, צפיתם ואיפה עצרתם ---------------- */
  function isDone(id) { return store.get(LS.done + id, '') === '1'; }
  function marks() {
    $$('[data-lesson-row]', page).forEach(function (r) {
      var id = r.getAttribute('data-lesson-row');
      var bar = $('.lbar i', r);
      if (!id || !bar) return;
      var it = LIST[indexOf(id)];
      var p = isDone(id) ? 1 : it && it.dur ? savedPos(id) / it.dur : 0;
      bar.style.width = Math.min(100, p * 100) + '%';
    });
    $$('[data-ids]', page).forEach(function (c) {
      var ids = c.getAttribute('data-ids').split(' ').filter(Boolean);
      var n = ids.filter(isDone).length;
      var w = $('.winds', c);
      if (w) w.style.setProperty('--done', n / (ids.length || 1));
      var of = $('[data-of]', c);
      if (of) of.textContent = n + ' מתוך ' + ids.length;
    });
    $$('[data-video]', page).forEach(function (a) { a.classList.toggle('is-seen', isDone('v:' + a.getAttribute('data-video'))); });
    $$('[data-seen]', page).forEach(function (b) { b.setAttribute('aria-pressed', String(isDone('v:' + b.getAttribute('data-seen')))); });
    progress();
  }

  /* עמוד ההתקדמות, והשורה בעמוד הבית */
  function progress() {
    var sum = $('[data-sum]', page);
    if (!sum) return;
    var heard = LIST.filter(function (l) { return isDone(l.id); }).length;
    var seen = 0;
    try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k.indexOf(LS.done + 'v:') === 0 && localStorage.getItem(k) === '1') seen++; } } catch (e) {}
    var meta = {};
    try { meta = JSON.parse(store.get('luria:syncmeta', '{}')) || {}; } catch (e) {}
    var open = LIST.filter(function (l) { return l.src && !isDone(l.id) && savedPos(l.id) > 10; })
      .sort(function (a, b) { return ((meta[b.id] || {}).pt || 0) - ((meta[a.id] || {}).pt || 0); });
    var bits = [];
    if (heard) bits.push('שמעתם ' + (heard === 1 ? 'שיעור אחד' : heard + ' שיעורים') + ' מתוך ' + LIST.length);
    if (seen) bits.push('צפיתם ב' + (seen === 1 ? 'סרטון אחד' : '־' + seen + ' סרטונים'));
    if (open.length) bits.push(open.length === 1 ? 'שיעור אחד באמצע' : open.length + ' שיעורים באמצע');
    if (bits.length) sum.textContent = bits.join(', ') + '.';
    var coil = $('[data-sum-coil]', page);
    if (coil) coil.style.setProperty('--p', (heard / (LIST.length || 1)) * 100 + '%');
    var list = $('[data-open]', page);
    if (!list) return;
    list.textContent = '';
    open.slice(0, 8).forEach(function (l) {
      var li = document.createElement('li');
      li.innerHTML = '<a class="lrow"><span class="ltitle"></span><span class="lsub"><span></span><span></span></span><span class="lbar" aria-hidden="true"><i></i></span></a>';
      $('a', li).href = l.href;
      $('.ltitle', li).textContent = l.title;
      var sub = $$('.lsub span', li);
      sub[0].textContent = l.sub;
      if (l.dur) {
        sub[1].textContent = 'נשארו ' + Math.max(1, Math.round((l.dur - savedPos(l.id)) / 60)) + ' דקות';
        $('.lbar i', li).style.width = Math.min(100, savedPos(l.id) / l.dur * 100) + '%';
      }
      list.appendChild(li);
    });
    $('[data-open-none]', page).hidden = open.length > 0;
  }
  /* התקדמות שהגיעה מהחשבון */
  window.addEventListener('luria:progress', function () {
    if (!CUR) try { var n = JSON.parse(store.get(LS.now, 'null')); if (n && indexOf(n.id) > -1) CUR = LIST[indexOf(n.id)]; } catch (e) {}
    marks();
    sync();
  });
  /* המפגש הבא נקבע לפי היום בישראל, גם אם האתר לא נבנה מחדש */
  function schedule() {
    $$('[data-sched]', page).forEach(function (s) {
      var today;
      try { today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }); } catch (e) { return; }
      var found = false;
      $$('li[data-date]', s).forEach(function (li) {
        var past = li.getAttribute('data-date') < today;
        li.classList.toggle('is-past', past);
        li.classList.toggle('is-next', !past && !found);
        if (!past) found = true;
      });
      s.toggleAttribute('data-over', !found);
    });
  }

  function norm(s) { return s.toLowerCase().replace(/[״"׳'`\u0591-\u05C7]/g, '').replace(/[–—-]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function search() {
    var q = $('#q', page);
    if (!q) return;
    var items = $$('[data-search]', $('#results', page)).map(function (el) { return { el: el.closest('li'), t: norm(el.getAttribute('data-search')) }; });
    var run = function () {
      var words = norm(q.value).split(' ').filter(Boolean);
      var n = 0;
      items.forEach(function (i) {
        var ok = words.every(function (w) { return i.t.indexOf(w) > -1; });
        i.el.hidden = !ok;
        if (ok) n++;
      });
      $$('[data-group]', page).forEach(function (g) { g.hidden = !$('li:not([hidden])', g); });
      $('#none', page).hidden = n > 0;
      $('#found', page).textContent = words.length ? 'נמצאו ' + n + ' תוצאות' : '';
    };
    q.value = new URLSearchParams(location.search).get('q') || q.value;
    q.addEventListener('input', run);
    run();
  }

  function zoom(d) {
    var z = Math.max(0.8, Math.min(1.6, (parseFloat(store.get(LS.zoom, '1')) || 1) + d * 0.1));
    if (d) store.set(LS.zoom, z.toFixed(1));
    document.documentElement.style.setProperty('--z', z.toFixed(1));
    $$('[data-zoom]', page).forEach(function (b) { b.disabled = b.getAttribute('data-zoom') > 0 ? z >= 1.59 : z <= 0.81; });
  }

  /* ================================================================ דפדוף */
  function stepHref(dir) {
    var a = $('a[data-step=' + (dir > 0 ? 'next' : 'prev') + ']', page);
    return a ? a.getAttribute('href') : null;
  }
  /* מעבר מדף השיעור לשכן: אם מאזינים, השיעור החדש מתחיל מיד */
  function flip(dir) {
    var href = stepHref(dir);
    if (!href) return;
    var id = viewing();
    if (id && CUR && CUR.id === id && !A.paused) {
      var it = LIST.filter(function (l) { return l.href === href; })[0];
      if (it && it.src) play(it); else A.pause();
    }
    go(href, { dir: dir });
  }
  function slide(dir) {
    return new Promise(function (ok) {
      if (!deck || !dir || calm.matches) return ok();
      var s = $('.sheet:not(.ghost)', deck);
      var gap = parseFloat(getComputedStyle(deck).columnGap) || 0;
      deck.classList.remove('is-drag');
      deck.classList.add('is-moving');
      void deck.offsetWidth;
      /* הדף הבא נמצא משמאל, ולכן התנועה היא ימינה */
      deck.style.transform = 'translate3d(' + dir * (s.offsetWidth + gap) + 'px,0,0)';
      setTimeout(ok, 310);
    });
  }
  function deckSetup(track) {
    var sx = 0, sy = 0, dx = 0, t0 = 0, state = 0, pid = null; // 0 מנוחה, 1 ממתין לכיוון, 2 גורר
    var home = function () {
      track.classList.remove('is-drag');
      track.classList.add('is-moving');
      track.style.transform = '';
      state = 0;
    };
    track.addEventListener('pointerdown', function (e) {
      if (busy || e.button || e.target.closest('input,iframe,.ghost')) return;
      sx = e.clientX; sy = e.clientY; dx = 0; t0 = e.timeStamp; state = 1; pid = e.pointerId;
    });
    track.addEventListener('pointermove', function (e) {
      if (!state || e.pointerId !== pid) return;
      dx = e.clientX - sx;
      if (state === 1) {
        if (Math.abs(e.clientY - sy) > 10 && Math.abs(e.clientY - sy) > Math.abs(dx)) { state = 0; return; }
        if (Math.abs(dx) < 10) return;
        state = 2;
        track.classList.remove('is-moving');
        track.classList.add('is-drag');
        try { track.setPointerCapture(pid); } catch (x) {}
      }
      var can = stepHref(dx > 0 ? 1 : -1);
      track.style.transform = 'translate3d(' + (can ? dx : dx * 0.2) + 'px,0,0)';
    });
    var end = function (e) {
      if (!state || e.pointerId !== pid) return;
      var was = state;
      state = 0;
      if (was !== 2) return;
      var dir = dx > 0 ? 1 : -1;
      var fast = Math.abs(dx) / Math.max(1, e.timeStamp - t0) > 0.45;
      if (e.type === 'pointerup' && stepHref(dir) && (Math.abs(dx) > 90 || (fast && Math.abs(dx) > 30))) flip(dir);
      else home();
    };
    track.addEventListener('pointerup', end);
    track.addEventListener('pointercancel', end);
    /* אחרי גרירה לא מפעילים את הכפתור שמתחת לאצבע */
    track.addEventListener('click', function (e) {
      if (Math.abs(dx) > 10) { e.preventDefault(); e.stopPropagation(); dx = 0; return; }
      var g = e.target.closest('.ghost');
      if (g) flip(g.getAttribute('data-side') === 'next' ? 1 : -1);
    }, true);
    track.addEventListener('dragstart', function (e) { e.preventDefault(); });
  }

  /* ================================================================ מעבר בין עמודים */
  var cache = {};
  var busy = false;
  var wanted = null;
  function grab(path) {
    if (!cache[path]) {
      cache[path] = fetch(path).then(function (r) {
        if (!r.ok) throw new Error(r.status);
        return r.text();
      });
      cache[path].catch(function () { delete cache[path]; });
    }
    return cache[path];
  }
  function internal(a) {
    if (!a || a.target || a.hasAttribute('download')) return null;
    var u = new URL(a.href, location.href);
    if (u.origin !== location.origin || !/(\/|\.html)$/.test(u.pathname) || u.pathname === '/legal.html') return null;
    return u;
  }
  try { history.scrollRestoration = 'manual'; } catch (e) {}
  function keepScroll() { try { history.replaceState({ y: window.scrollY }, ''); } catch (e) {} }

  function go(href, o) {
    o = o || {};
    var u = new URL(href, location.href);
    if (busy) { wanted = [href, o]; return; }
    busy = true;
    var stepKey = o.dir && document.activeElement && document.activeElement.getAttribute('data-step');
    Promise.all([grab(u.pathname), slide(o.dir)]).then(function (res) {
      var doc = new DOMParser().parseFromString(res[0], 'text/html');
      var fresh = doc.getElementById('page');
      if (!fresh) throw new Error('no page');
      if (!o.pop) { keepScroll(); history.pushState({ y: 0 }, '', u.href); }
      page.innerHTML = fresh.innerHTML;
      document.title = doc.title;
      document.body.className = doc.body.className;
      document.body.setAttribute('style', doc.body.getAttribute('style') || '');
      var nav = doc.querySelectorAll('.nav a');
      $$('.nav a').forEach(function (a, i) {
        if (nav[i] && nav[i].hasAttribute('aria-current')) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      });
      setup();
      var same = stepKey && $('a[data-step=' + stepKey + ']', page);
      (same || page).focus({ preventScroll: true });
      var hash = u.hash && document.getElementById(decodeURIComponent(u.hash.slice(1)));
      if (hash && !o.pop) hash.scrollIntoView();
      else window.scrollTo(0, o.y || 0);
      say(document.title.split(' · ')[0]);
      if (window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: location.pathname, title: document.title });
      busy = false;
      if (wanted) { var w = wanted; wanted = null; go(w[0], w[1]); }
    }).catch(function () { location.href = u.href; });
  }

  document.addEventListener('click', function (e) {
    /* פקדי הנגן */
    var act = e.target.closest('[data-act]');
    var b = act && act.closest('[data-player]');
    if (b) {
      var id = b.getAttribute('data-id');
      var it = LIST[indexOf(id)];
      var mine = CUR && CUR.id === id;
      switch (act.getAttribute('data-act')) {
        case 'toggle': if (mine) toggle(); else if (it) play(it); break;
        case 'back': case 'fwd':
          var d = act.getAttribute('data-act') === 'fwd' ? 15 : -15;
          if (mine) seekTo(where() + d);
          else if (it) { store.set(LS.pos + id, String(Math.max(0, Math.min(it.dur - 1, savedPos(id) + d)))); sync(); }
          break;
        case 'rate':
          rate = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
          A.defaultPlaybackRate = A.playbackRate = rate;
          store.set(LS.rate, String(rate)); sync(); break;
        case 'auto': auto = !auto; store.set(LS.auto, auto ? '1' : '0'); sync(); break;
        case 'listened': store.set(LS.done + id, store.get(LS.done + id, '') === '1' ? '0' : '1'); sync(); break;
      }
      return;
    }
    var sb = e.target.closest('[data-seen]');
    if (sb) {
      var vid = 'v:' + sb.getAttribute('data-seen');
      store.set(LS.done + vid, isDone(vid) ? '0' : '1');
      marks();
      return;
    }
    var z = e.target.closest('[data-zoom]');
    if (z) { zoom(parseInt(z.getAttribute('data-zoom'), 10)); return; }

    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest('a[href]');
    if (!a) return;

    /* וידאו: הנגן של יוטיוב נטען רק בלחיצה, וההקלטה נעצרת */
    var v = a.closest('[data-yt]');
    if (v) {
      e.preventDefault();
      A.pause();
      store.set(LS.done + 'v:' + v.getAttribute('data-yt'), '1');
      marks();
      var f = document.createElement('iframe');
      f.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(v.getAttribute('data-yt')) + '?autoplay=1&rel=0&playsinline=1';
      f.title = v.getAttribute('data-title');
      f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      f.referrerPolicy = 'strict-origin-when-cross-origin';
      f.allowFullscreen = true;
      v.textContent = '';
      v.appendChild(f);
      f.focus();
      return;
    }
    var u = internal(a);
    if (!u) return;
    if (u.pathname === location.pathname && u.hash) return; // עוגן בתוך העמוד
    e.preventDefault();
    if (a.hasAttribute('data-step')) flip(a.getAttribute('data-step') === 'next' ? 1 : -1);
    else go(u.href);
  });
  document.addEventListener('submit', function (e) {
    var f = e.target.closest('form.search');
    if (!f) return;
    e.preventDefault();
    go('/lessons.html?q=' + encodeURIComponent(f.elements.q.value.trim()));
  });
  /* טעינה מוקדמת של הדף שכנראה ייפתח */
  document.addEventListener('pointerover', function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    var u = a && internal(a);
    if (u) grab(u.pathname).catch(function () {});
  });
  var lastPath = location.pathname;
  window.addEventListener('popstate', function (e) {
    if (location.pathname === lastPath && !e.state) return;
    go(location.href, { pop: true, y: e.state && e.state.y });
  });
  var sT;
  window.addEventListener('scroll', function () { clearTimeout(sT); sT = setTimeout(function () { if (!busy) keepScroll(); }, 150); }, { passive: true });

  /* ================================================================ תצוגה */
  (function () {
    var root = document.documentElement;
    var panel = document.getElementById('view');
    var btn = $('[data-view]');
    if (!panel || !btn) return;
    var night = window.matchMedia('(prefers-color-scheme:dark)');
    var range = document.getElementById('dim');
    var shade = document.createElement('div');
    shade.className = 'dim';
    shade.setAttribute('aria-hidden', 'true');
    document.body.appendChild(shade);

    function theme() {
      var m = store.get('luria:theme', 'light');
      var dark = m === 'dark' || (m === 'auto' && night.matches);
      if (dark) root.setAttribute('data-theme', 'dark'); else root.removeAttribute('data-theme');
      $('meta[name=theme-color]').content = dark ? '#05202a' : '#ffffff';
      $$('input[name=theme]', panel).forEach(function (r) { r.checked = r.value === m; });
    }
    function dim() {
      var v = Math.max(40, Math.min(100, parseInt(store.get('luria:dim', '100'), 10) || 100));
      shade.style.opacity = String(1 - v / 100);
      range.value = String(v);
      range.setAttribute('aria-valuetext', v + '%');
      $('[data-dim]', panel).textContent = v + '%';
    }
    function open(on) {
      panel.hidden = !on;
      btn.setAttribute('aria-expanded', String(on));
      if (on) $('input:checked', panel).focus({ preventScroll: true });
    }
    btn.addEventListener('click', function () { open(panel.hidden); });
    panel.addEventListener('change', function (e) {
      if (e.target.name === 'theme') { store.set('luria:theme', e.target.value); theme(); }
    });
    range.addEventListener('input', function () { store.set('luria:dim', range.value); dim(); });
    document.addEventListener('pointerdown', function (e) {
      if (!panel.hidden && !panel.contains(e.target) && !btn.contains(e.target)) open(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !panel.hidden) { open(false); btn.focus(); }
    });
    if (night.addEventListener) night.addEventListener('change', theme);
    window.addEventListener('luria:page', function () { open(false); });
    theme();
    dim();
  })();

  /* ---------------- התחלה ---------------- */
  try {
    var now = JSON.parse(store.get(LS.now, 'null'));
    if (now && indexOf(now.id) > -1 && LIST[indexOf(now.id)].src) {
      CUR = LIST[indexOf(now.id)];
      if (now.t && !savedPos(now.id)) store.set(LS.pos + now.id, String(now.t)); // פורמט קודם
    }
  } catch (e) {}
  setup();
  if (history.state && history.state.y && !location.hash) window.scrollTo(0, history.state.y);
})();
