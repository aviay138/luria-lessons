/* שיעורי הרב אב״י לוריא — התנהגות הדף: נגן, נגן מלווה, זיכרון מקום האזנה, חיפוש */
(function () {
  'use strict';

  var LS_POS = 'luria:pos:';
  var LS_DONE = 'luria:done:';
  var LS_NOW = 'luria:now';
  var store = {
    get: function (k, d) {
      try { var v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; }
    },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  };

  function fmt(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    var s = Math.floor(sec % 60);
    var m = Math.floor(sec / 60) % 60;
    var h = Math.floor(sec / 3600);
    var mm = String(m).padStart(2, '0');
    var ss = String(s).padStart(2, '0');
    return h ? h + ':' + mm + ':' + ss : m + ':' + ss;
  }

  /* ---------------- header ---------------- */
  var top = document.getElementById('topbar');
  if (top) {
    var onScroll = function () { top.classList.toggle('stuck', window.scrollY > 8); };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  /* ================================================================
     נגן אחד לכל האתר + נגן מלווה קבוע בתחתית
     ================================================================ */
  var A = null;
  var CUR = { id: null, src: null, title: '', href: '' };
  var lastSave = 0;

  function nowRead() {
    try { var o = JSON.parse(localStorage.getItem(LS_NOW) || 'null'); return (o && o.id && o.src) ? o : null; }
    catch (e) { return null; }
  }
  function nowWrite(o) {
    try {
      if (o) localStorage.setItem(LS_NOW, JSON.stringify(o));
      else localStorage.removeItem(LS_NOW);
    } catch (e) {}
  }
  function persistNow(playing) {
    if (!CUR.id || !A) return;
    nowWrite({
      id: CUR.id, src: CUR.src, title: CUR.title, href: CUR.href,
      t: A.currentTime || 0, d: isFinite(A.duration) ? A.duration : 0,
      playing: playing === undefined ? !A.paused : !!playing,
    });
  }

  function audio() {
    if (A) return A;
    A = new Audio();
    A.preload = 'metadata';
    A.addEventListener('loadedmetadata', function () {
      sync();
    });
    A.addEventListener('timeupdate', function () {
      sync();
      var t = Math.floor(A.currentTime);
      if (t - lastSave >= 3) {
        lastSave = t;
        if (CUR.id) store.set(LS_POS + CUR.id, String(A.currentTime));
        persistNow();
      }
    });
    A.addEventListener('play', function () { persistNow(true); sync(); });
    A.addEventListener('pause', function () {
      if (CUR.id) store.set(LS_POS + CUR.id, String(A.currentTime));
      persistNow(false);
      sync();
    });
    A.addEventListener('ended', function () {
      if (CUR.id) store.set(LS_POS + CUR.id, '0');
      persistNow(false);
      var b = document.querySelector('[data-player][data-id="' + CUR.id + '"] [data-act="listened"]');
      if (b && b.getAttribute('aria-pressed') !== 'true') b.click();
      sync();
    });
    return A;
  }

  /* טעינת שיעור לנגן. אותו שיעור ממשיך מהמקום שבו הוא נמצא. */
  function load(id, src, title, href, savedT) {
    var a = audio();
    if (CUR.id !== id || a.getAttribute('src') !== src) {
      CUR = { id: id, src: src, title: title || '', href: href || '' };
      a.src = src;
      a.addEventListener('loadedmetadata', function once() {
        a.removeEventListener('loadedmetadata', once);
        var t = savedT;
        if (t === undefined) t = parseFloat(store.get(LS_POS + id, '0')) || 0;
        if (t > 5 && (!isFinite(a.duration) || t < a.duration - 10)) a.currentTime = t;
        sync();
      });
    }
    return a;
  }

  /* ---------------- נגן מלווה ---------------- */
  var mini = null;

  function buildMini() {
    if (mini) return mini;
    mini = document.createElement('div');
    mini.className = 'mini';
    mini.id = 'mini';
    mini.hidden = true;
    mini.innerHTML =
      '<div class="mini-in">' +
        '<button class="mini-b" type="button" data-mini="toggle" aria-label="נגן או השהה">' +
          '<svg class="ic-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>' +
          '<svg class="ic-pause" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.4v14H7zM13.6 5H17v14h-3.4z"/></svg>' +
        '</button>' +
        '<a class="mini-t" data-mini="link" href="#"><span class="mini-k">ממשיך להאזין</span><b data-mini-title></b></a>' +
        '<input class="mini-seek" type="range" min="0" max="1000" value="0" step="1" aria-label="מיקום בהקלטה" data-mini="seek">' +
        '<time class="mini-time" data-mini-cur>0:00</time>' +
        '<button class="mini-x" type="button" data-mini="close" aria-label="סגירת הנגן">×</button>' +
      '</div>';
    document.body.appendChild(mini);

    mini.querySelector('[data-mini="toggle"]').addEventListener('click', function () {
      var a = audio();
      if (a.paused) {
        if (!a.getAttribute('src')) load(CUR.id, CUR.src, CUR.title, CUR.href);
        a.play().catch(function () {});
      } else a.pause();
    });
    mini.querySelector('[data-mini="seek"]').addEventListener('input', function (e) {
      var a = audio();
      if (a.duration) a.currentTime = (Number(e.target.value) / 1000) * a.duration;
      sync();
    });
    mini.querySelector('[data-mini="close"]').addEventListener('click', function () {
      var a = audio();
      try { a.pause(); } catch (e) {}
      try { a.removeAttribute('src'); a.load(); } catch (e) {}
      CUR = { id: null, src: null, title: '', href: '' };
      nowWrite(null);
      sync();
    });
    return mini;
  }

  function showMini(show) {
    var m = buildMini();
    m.hidden = !show;
    document.documentElement.classList.toggle('has-mini', !!show);
    if (show) {
      var t = m.querySelector('[data-mini-title]');
      var l = m.querySelector('[data-mini="link"]');
      if (t) t.textContent = CUR.title || 'שיעור';
      if (l) l.setAttribute('href', CUR.href || '#');
    }
  }

  /* האם השיעור הזה מוצג בעמוד הנוכחי עם נגן משלו */
  function onOwnPage() {
    return !!(CUR.id && document.querySelector('[data-player][data-id="' + CUR.id + '"]'));
  }

  function sync() {
    var a = A;
    var cur = a ? a.currentTime || 0 : 0;
    var dur = a && isFinite(a.duration) ? a.duration : 0;
    var playing = a ? !a.paused : false;
    if (!dur && CUR.id) {
      /* עוד לא נטען: מציגים את המקום השמור */
      cur = parseFloat(store.get(LS_POS + CUR.id, '0')) || 0;
    }

    document.querySelectorAll('[data-player]').forEach(function (box) {
      var mine = box.getAttribute('data-id') === CUR.id;
      box.classList.toggle('playing', mine && playing);
      var range = box.querySelector('[data-act="seek"]');
      var curEl = box.querySelector('[data-cur]');
      var totEl = box.querySelector('[data-tot]');
      if (!mine) {
        if (range) { range.value = '0'; range.style.setProperty('--p', '0%'); }
        if (curEl) curEl.textContent = '0:00';
        return;
      }
      var p = dur ? (cur / dur) * 1000 : 0;
      if (range) { range.value = String(p); range.style.setProperty('--p', (p / 10) + '%'); }
      if (curEl) curEl.textContent = fmt(cur);
      if (totEl && dur) totEl.textContent = fmt(dur);
    });

    if (!CUR.id) { showMini(false); return; }

    var shouldShow = !onOwnPage() && (playing || cur > 0 || (a && a.getAttribute('src')));
    showMini(shouldShow);
    if (shouldShow) {
      var m = mini;
      var ms = m.querySelector('[data-mini="seek"]');
      var mt = m.querySelector('[data-mini-cur]');
      if (ms) { ms.value = String(dur ? (cur / dur) * 1000 : 0); }
      if (mt) mt.textContent = fmt(cur) + (dur ? ' / ' + fmt(dur) : '');
      m.classList.toggle('playing', playing);
    }
  }

  /* ---------------- נגנים בעמוד ---------------- */
  document.querySelectorAll('[data-player]').forEach(function (box) {
    var id = box.getAttribute('data-id') || 'x';
    var src = box.getAttribute('data-src');
    var title = box.getAttribute('data-title') || document.title;
    var href = location.pathname + location.search;
    var btn = box.querySelector('[data-act="toggle"]');
    var range = box.querySelector('[data-act="seek"]');
    var rateBtn = box.querySelector('[data-act="rate"]');
    var doneBtn = box.querySelector('[data-act="listened"]');
    var rates = [1, 1.25, 1.5, 2, 0.75];
    var ri = 0;

    if (doneBtn) {
      var isDone = store.get(LS_DONE + id, '') === '1';
      doneBtn.setAttribute('aria-pressed', isDone ? 'true' : 'false');
      doneBtn.textContent = isDone ? '✓ נשמע' : 'סמנו כשמעתי';
      doneBtn.addEventListener('click', function () {
        var now = doneBtn.getAttribute('aria-pressed') !== 'true';
        doneBtn.setAttribute('aria-pressed', now ? 'true' : 'false');
        doneBtn.textContent = now ? '✓ נשמע' : 'סמנו כשמעתי';
        store.set(LS_DONE + id, now ? '1' : '0');
      });
    }

    function ensure() { return load(id, src, title, href); }

    if (btn && src) {
      btn.addEventListener('click', function () {
        var a = ensure();
        if (a.paused) a.play().catch(function () {}); else a.pause();
      });
    }
    if (range && src) {
      range.addEventListener('input', function () {
        var a = ensure();
        if (a.duration) a.currentTime = (Number(range.value) / 1000) * a.duration;
        sync();
      });
    }
    box.querySelectorAll('[data-act="back"],[data-act="fwd"]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!src) return;
        var a = ensure();
        a.currentTime = Math.max(0, Math.min((a.duration || 0), a.currentTime + (b.getAttribute('data-act') === 'fwd' ? 15 : -15)));
        sync();
      });
    });
    if (rateBtn && src) {
      rateBtn.addEventListener('click', function () {
        ri = (ri + 1) % rates.length;
        var a = ensure();
        a.playbackRate = rates[ri];
        rateBtn.textContent = rates[ri] + '×';
      });
    }
  });

  /* דפדפן חוסם השמעה אוטומטית: מחכים למגע הראשון ואז ממשיכים מאותה נקודה */
  function armGesture() {
    if (armGesture.armed) return;
    armGesture.armed = true;
    var go = function () {
      document.removeEventListener('pointerdown', go, true);
      document.removeEventListener('keydown', go, true);
      document.removeEventListener('touchstart', go, true);
      armGesture.armed = false;
      var a = audio();
      if (!a.getAttribute('src') && CUR.id) load(CUR.id, CUR.src, CUR.title, CUR.href);
      a.play().catch(function () {});
    };
    document.addEventListener('pointerdown', go, true);
    document.addEventListener('keydown', go, true);
    document.addEventListener('touchstart', go, true);
  }

  /* ---------------- שחזור האזנה אחרי מעבר עמוד ---------------- */
  (function restore() {
    var saved = nowRead();
    if (!saved) return;
    CUR = { id: saved.id, src: saved.src, title: saved.title || '', href: saved.href || '' };

    if (onOwnPage()) {
      /* בעמוד של השיעור עצמו: הנגן הרגיל ממשיך מאותה נקודה */
      var box = document.querySelector('[data-player][data-id="' + CUR.id + '"]');
      load(CUR.id, box.getAttribute('data-src'), CUR.title, location.pathname + location.search, saved.t || 0);
      var a = audio();
      if (saved.playing) {
        var p = a.play();
        if (p && p.catch) p.catch(function () { armGesture(); sync(); });
      }
      sync();
      return;
    }

    /* בעמוד אחר: נגן מלווה, טוען את השיעור ועוצר במקום השמור */
    showMini(true);
    var a2 = audio();
    a2.addEventListener('loadedmetadata', function () {
      if (saved.t) { try { a2.currentTime = saved.t; } catch (e) {} }
      sync();
      if (saved.playing) a2.play().catch(function () { armGesture(); sync(); });
    }, { once: true });
    a2.src = saved.src;
    if (saved.playing) {
      var p2 = a2.play();
      if (p2 && p2.catch) p2.catch(function () { armGesture(); sync(); });
    }
    sync();
  })();

  window.addEventListener('pagehide', function () {
    if (A && CUR.id) {
      store.set(LS_POS + CUR.id, String(A.currentTime || 0));
      persistNow(!A.paused);
    }
  });

  /* ---------------- progress on lesson rows ---------------- */
  document.querySelectorAll('[data-progress]').forEach(function (el) {
    var id = el.getAttribute('data-progress');
    var done = store.get(LS_DONE + id, '') === '1';
    if (done) { el.style.width = '100%'; el.style.opacity = '.55'; return; }
    var pos = parseFloat(store.get(LS_POS + id, '0')) || 0;
    if (pos > 10) el.style.width = Math.min(96, Math.max(3, pos / 60)) + '%';
  });

  /* ---------------- search ---------------- */
  var q = document.getElementById('q');
  if (q) {
    var rows = Array.prototype.slice.call(document.querySelectorAll('[data-lesson-row]'));
    var none = document.getElementById('none');
    var filter = function () {
      var v = q.value.trim().toLowerCase();
      var shown = 0;
      rows.forEach(function (r) {
        var hay = (r.getAttribute('data-search') || '').toLowerCase();
        var ok = !v || hay.indexOf(v) !== -1;
        r.hidden = !ok;
        if (ok) shown++;
      });
      if (none) none.hidden = shown !== 0;
    };
    q.addEventListener('input', filter);
    document.addEventListener('keydown', function (e) {
      if (e.key === '/' && document.activeElement !== q) { e.preventDefault(); q.focus(); }
    });
  }
})();
