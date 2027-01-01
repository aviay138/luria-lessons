/* שיעורי הרב אבי לוריא — התנהגות הדף: נגן, זיכרון מקום האזנה, חיפוש */
(function () {
  'use strict';

  var LS_POS = 'luria:pos:';
  var LS_DONE = 'luria:done:';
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

  /* ---------------- players ---------------- */
  document.querySelectorAll('[data-player]').forEach(function (box) {
    var id = box.getAttribute('data-id') || 'x';
    var src = box.getAttribute('data-src');
    var btn = box.querySelector('[data-act="toggle"]');
    var range = box.querySelector('[data-act="seek"]');
    var cur = box.querySelector('[data-cur]');
    var tot = box.querySelector('[data-tot]');
    var rateBtn = box.querySelector('[data-act="rate"]');
    var doneBtn = box.querySelector('[data-act="listened"]');
    var audio = null;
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

    function ensure() {
      if (audio) return audio;
      audio = new Audio();
      audio.preload = 'metadata';
      audio.src = src;
      audio.addEventListener('loadedmetadata', function () {
        if (tot && isFinite(audio.duration)) tot.textContent = fmt(audio.duration);
        var saved = parseFloat(store.get(LS_POS + id, '0')) || 0;
        if (saved > 5 && saved < audio.duration - 10) {
          audio.currentTime = saved;
          paint();
        }
      });
      audio.addEventListener('timeupdate', function () {
        paint();
        if (Math.floor(audio.currentTime) % 5 === 0) store.set(LS_POS + id, String(audio.currentTime));
      });
      audio.addEventListener('play', function () { box.classList.add('playing'); });
      audio.addEventListener('pause', function () {
        box.classList.remove('playing');
        store.set(LS_POS + id, String(audio.currentTime));
      });
      audio.addEventListener('ended', function () {
        box.classList.remove('playing');
        store.set(LS_POS + id, '0');
        if (doneBtn && doneBtn.getAttribute('aria-pressed') !== 'true') doneBtn.click();
      });
      return audio;
    }

    function paint() {
      if (!audio || !range) return;
      var p = audio.duration ? (audio.currentTime / audio.duration) * 1000 : 0;
      range.value = String(p);
      range.style.setProperty('--p', (p / 10) + '%');
      if (cur) cur.textContent = fmt(audio.currentTime);
      if (tot && isFinite(audio.duration)) tot.textContent = fmt(audio.duration);
    }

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
        paint();
      });
    }
    box.querySelectorAll('[data-act="back"],[data-act="fwd"]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!src) return;
        var a = ensure();
        a.currentTime = Math.max(0, Math.min((a.duration || 0), a.currentTime + (b.getAttribute('data-act') === 'fwd' ? 15 : -15)));
        paint();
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
