/* שיעורי הרב אב״י לוריא: התחברות עם גוגל ושמירת ההתקדמות בין מכשירים.
   הממשק יושב בעמוד "ההתקדמות שלי" (האלמנט data-account, התבנית ב-build.mjs). אין כפתור צף.
   הקובץ קורא וכותב את אותם מפתחות localStorage שהנגן כבר משתמש בהם
   (luria:pos:<id>, luria:done:<id>, luria:now), ומסנכרן אותם לחשבון המשתמש.
   Firebase נטען רק בעמוד ההתקדמות, או כשכבר יש התחברות. */
(function () {
  'use strict';

  var CFG = {
    apiKey: 'AIzaSyA7DVPzxtSpyhX8yPmX8h82RZ3X4PpbMkE',
    authDomain: 'luria-lessons.firebaseapp.com',
    projectId: 'luria-lessons',
    storageBucket: 'luria-lessons.firebasestorage.app',
    messagingSenderId: '753405241649',
    appId: '1:753405241649:web:8a214577b05c4cead12810'
  };
  var SDK = 'https://www.gstatic.com/firebasejs/10.14.1/';
  var P = 'luria:pos:', D = 'luria:done:', NOW = 'luria:now';
  var META = 'luria:syncmeta', HINT = 'luria:sync';

  var busy = false;          // כותב בעצמו, לא לתעד זמנים
  var fb = null;             // מודולי Firebase, רק אחרי שהטעינה הסתיימה
  var loading = null;        // ההבטחה של הטעינה
  var user = null;
  var pushing = 0, pushTimer = 0;
  var applying = false;

  function rd(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function wr(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  function meta() {
    try { return JSON.parse(rd(META) || '{}') || {}; } catch (e) { return {}; }
  }
  function setMeta(id, field, t) {
    var m = meta();
    m[id] = m[id] || {};
    if (t - (m[id][field] || 0) < 8000) return;   // לא כותב על כל שמירה של 4 שניות
    m[id][field] = t;
    busy = true;
    wr(META, JSON.stringify(m));
    busy = false;
  }

  /* ---------------------------------------------------- איסוף מהמכשיר */
  function collect() {
    var m = meta(), out = {}, i, k, id, v;
    try {
      for (i = 0; i < localStorage.length; i++) {
        k = localStorage.key(i);
        if (!k) continue;
        if (k.indexOf(P) === 0) {
          id = k.slice(P.length);
          v = parseFloat(rd(k));
          if (isFinite(v) && v >= 0) {
            out[id] = out[id] || {};
            out[id].p = v;
            out[id].pt = (m[id] && m[id].pt) || 0;
          }
        } else if (k.indexOf(D) === 0) {
          id = k.slice(D.length);
          out[id] = out[id] || {};
          out[id].d = rd(k) === '1' ? 1 : 0;
          out[id].dt = (m[id] && m[id].dt) || 0;
        }
      }
    } catch (e) {}
    return out;
  }

  function nowLocal() {
    var raw = rd(NOW), id = '';
    try { id = (JSON.parse(raw || 'null') || {}).id || ''; } catch (e) {}
    var m = meta();
    return { id: id, nt: (m.now && m.now.nt) || 0 };
  }

  /* ---------------------------------------------------- מיזוג (החדש מנצח) */
  function merge(a, b) {
    var ids = {}, out = {}, i;
    var ka = Object.keys(a || {}), kb = Object.keys(b || {});
    for (i = 0; i < ka.length; i++) ids[ka[i]] = 1;
    for (i = 0; i < kb.length; i++) ids[kb[i]] = 1;
    for (var id in ids) {
      var x = (a && a[id]) || {}, y = (b && b[id]) || {}, o = {};
      if (x.p !== undefined && (y.p === undefined || (x.pt || 0) >= (y.pt || 0))) { o.p = x.p; o.pt = x.pt || 0; }
      else if (y.p !== undefined) { o.p = y.p; o.pt = y.pt || 0; }
      if (x.d !== undefined && (y.d === undefined || (x.dt || 0) >= (y.dt || 0))) { o.d = x.d; o.dt = x.dt || 0; }
      else if (y.d !== undefined) { o.d = y.d; o.dt = y.dt || 0; }
      if (o.p !== undefined || o.d !== undefined) out[id] = o;
    }
    return out;
  }

  /* ---------------------------------------------------- כתיבה למכשיר */
  function apply(items, now) {
    var changed = false, id, cur, want;
    applying = true;
    for (id in items) {
      var it = items[id];
      if (it.p !== undefined) {
        cur = parseFloat(rd(P + id));
        want = it.p;
        if (!isFinite(cur) || Math.abs(cur - want) > 0.5) { wr(P + id, String(want)); changed = true; }
      }
      if (it.d !== undefined) {
        cur = rd(D + id);
        want = it.d === 1 ? '1' : '0';
        if (cur !== want) { wr(D + id, want); changed = true; }
      }
    }
    if (now && now.id && rd(NOW) === null) { wr(NOW, JSON.stringify({ id: now.id })); }
    var m = meta();
    for (id in items) {
      m[id] = m[id] || {};
      if ((items[id].pt || 0) > (m[id].pt || 0)) m[id].pt = items[id].pt;
      if ((items[id].dt || 0) > (m[id].dt || 0)) m[id].dt = items[id].dt;
    }
    if (now && now.nt) { m.now = m.now || {}; m.now.nt = Math.max(m.now.nt || 0, now.nt); }
    wr(META, JSON.stringify(m));
    applying = false;
    return changed;
  }

  /* ---------------------------------------------------- דחיפת שינויים */
  function schedulePush(fast) {
    if (!user) return;
    if (pushTimer && !fast) return;   // בזמן האזנה: לכל היותר כתיבה אחת בדקה
    clearTimeout(pushTimer);
    pushTimer = setTimeout(push, fast ? 3000 : 60000);
  }
  function push() {
    if (!user || !fb) return;
    clearTimeout(pushTimer);
    pushTimer = 0;
    var items = collect(), now = nowLocal();
    pushing++;
    fb.s.setDoc(fb.s.doc(fb.db, 'users', user.uid), {
      items: items,
      now: now,
      name: user.displayName || '',
      photo: user.photoURL || '',
      updated: fb.s.serverTimestamp()
    }, { merge: true }).then(function () {
      pushing--;
      saved();
    }, function () {
      pushing--;
      if (user) notSaved();
    });
  }

  /* ---------------------------------------------------- טעינת Firebase */
  function load() {
    if (loading) return loading;
    loading = Promise.all([
      import(SDK + 'firebase-app.js'),
      import(SDK + 'firebase-auth.js'),
      import(SDK + 'firebase-firestore.js')
    ]).then(function (m) {
      var app = m[0].initializeApp(CFG);
      var db = m[2].initializeFirestore(app, {
        localCache: m[2].persistentLocalCache({ tabManager: m[2].persistentMultipleTabManager() })
      });
      fb = { a: m[1], s: m[2], auth: m[1].getAuth(app), db: db };
      fb.a.onAuthStateChanged(fb.auth, onUser);
      return fb;
    });
    loading.catch(function () { loading = null; });
    return loading;
  }

  /* ---------------------------------------------------- מהחשבון למכשיר */
  function sync() {
    if (!user || !fb) return;
    var ref = fb.s.doc(fb.db, 'users', user.uid);
    fb.s.getDoc(ref).then(function (snap) {
      var data = snap.exists() ? (snap.data() || {}) : {};
      var merged = merge(collect(), data.items || {});
      var mine = nowLocal();
      var now = data.now && (data.now.nt || 0) > (mine.nt || 0) ? data.now : mine;
      if (apply(merged, data.now || null)) window.dispatchEvent(new Event('luria:progress'));
      return fb.s.setDoc(ref, {
        items: merged,
        now: now,
        name: user.displayName || '',
        photo: user.photoURL || '',
        updated: fb.s.serverTimestamp()
      }, { merge: true });
    }).then(saved).catch(notSaved);
  }
  function saved() {
    savedAt = new Date();
    paint('on');
  }
  function notSaved() {
    paint('on', 'השמירה בחשבון לא הצליחה כרגע. ההתקדמות שמורה בדפדפן הזה, וננסה שוב בפתיחה הבאה של האתר.');
  }

  /* ---------------------------------------------------- הממשק בעמוד ההתקדמות */
  var state = 'load', message = '', savedAt = null;

<<<<<<< Updated upstream
  function css() {
    if (styles) return;
    styles = true;
    var s = document.createElement('style');
    s.textContent = [
      '.lsync{position:relative;z-index:70;direction:rtl;font:400 .95rem/1.2 Heebo,"Segoe UI",Arial,sans-serif;color:#1c2340}',
      '.lsync.is-fixed{position:fixed;inset-inline-end:.8rem;bottom:.8rem}',
      'html.has-mini .lsync.is-fixed{bottom:calc(5.2rem + env(safe-area-inset-bottom) + .6rem)}',
      '.lsync.is-inline{display:inline-flex;align-items:center;font:inherit;color:inherit}',
      '.lsync.is-inline .lsync-b{background:transparent;border-color:currentColor;box-shadow:none;padding:.2rem .5rem;min-height:2.2rem;opacity:.9}',
      '.lsync.is-inline .lsync-b:hover{background:#ffffff1f;opacity:1}',
      '.lsync-b{display:flex;align-items:center;gap:.45rem;background:#fff;border:1px solid #d8dee9;border-radius:999px;padding:.45rem .8rem;box-shadow:0 2px 10px #1c234022;cursor:pointer;min-height:2.5rem;font:inherit;color:inherit}',
      '.lsync-b:hover{background:#f4f7fb}',
      '.lsync-b:focus-visible{outline:3px solid #1d4f9c;outline-offset:2px}',
      '.lsync-b img,.lsync-b svg{width:1.15rem;height:1.15rem;flex:none}',
      '.lsync-b img{border-radius:50%}',
      '.lsync.is-inline .lsync-p{inset-inline-end:auto;inset-inline-start:0;top:calc(100% + .45rem);bottom:auto}',
      '.lsync-p{position:absolute;inset-inline-end:0;bottom:calc(100% + .45rem);background:#fff;border:1px solid #d8dee9;border-radius:.7rem;box-shadow:0 8px 26px #1c234033;padding:.7rem .85rem;min-width:15rem;max-width:19rem;text-align:start}',
      '.lsync-p p{margin:0 0 .6rem;font-size:.85rem;line-height:1.45;color:#4a5470}',
      '.lsync-p button{font:inherit;background:#f4f7fb;border:1px solid #d8dee9;border-radius:.45rem;padding:.35rem .7rem;cursor:pointer;min-height:2.2rem}',
      '.lsync-p button:hover{background:#e9eff7}',
      '.lsync-err{margin:.5rem 0 0;font-size:.8rem;color:#a3242b;max-width:17rem}',
      '@media print{.lsync{display:none!important}}'
    ].join('');
    document.head.appendChild(s);
  }

  function gicon() {
    return '<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.6 30.2 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.8 6.1C12.3 13.2 17.6 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.6c0-1.6-.1-2.8-.4-4.1H24v7.8h12.5c-.3 2.1-1.6 5.2-4.7 7.3l7.6 5.9c4.5-4.2 6.7-10.3 6.7-16.9z"/><path fill="#FBBC05" d="M10.4 28.7c-.5-1.5-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6.1C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l7.8-6.1z"/><path fill="#34A853" d="M24 48c6.2 0 11.5-2 15.4-5.6l-7.6-5.9c-2 1.4-4.7 2.4-7.8 2.4-6.4 0-11.7-3.7-13.6-8.9l-7.8 6.1C6.5 42.6 14.6 48 24 48z"/></svg>';
  }

  function avatar(u) {
    if (u.photoURL) return '<img src="' + u.photoURL.replace(/"/g, '&quot;') + '" alt="" referrerpolicy="no-referrer">';
    return gicon();
  }

  function paint(state, err) {
    if (!wrap) return;
    css();
    if (state === 'off') {
      btn.innerHTML = gicon() + '<span>התחברות</span>';
      btn.setAttribute('aria-label', 'התחברות עם גוגל, כדי לשמור את ההתקדמות בין מכשירים');
      btn.disabled = false;
    } else if (state === 'busy') {
      btn.innerHTML = gicon() + '<span>מתחבר…</span>';
      btn.disabled = true;
    } else if (state === 'on') {
      btn.innerHTML = avatar(user) + '<span>' + ((user && user.displayName) ? user.displayName.split(' ')[0] : 'מחובר') + '</span>';
      btn.setAttribute('aria-label', 'החשבון המחובר: ' + ((user && user.displayName) || '') + '. לחיצה תפתח אפשרויות');
      btn.disabled = false;
=======
  function paint(next, msg) {
    if (next) { state = next; message = msg || ''; }
    var box = document.querySelector('[data-account]');
    if (!box) return;
    var on = state === 'on' && user;
    var $ = function (k) { return box.querySelector('[data-acc-' + k + ']'); };
    $('off').hidden = !!on;
    $('on').hidden = !on;
    var b = $('in');
    b.disabled = state === 'load' || state === 'busy';
    $('label').textContent = state === 'busy' ? 'מתחברים…' : 'התחברות עם Google';
    if (on) {
      $('name').textContent = user.displayName || user.email || 'חשבון Google';
      $('time').textContent = savedAt
        ? 'ההתקדמות נשמרה בחשבון בשעה ' + savedAt.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }) + '.'
        : 'שומרים את ההתקדמות בחשבון…';
>>>>>>> Stashed changes
    }
    $('note').textContent = message;
  }

  /* נקרא בכל כניסה לעמוד. הטעינה מוקדמת, כדי שחלון ההתחברות ייפתח ישר מהלחיצה */
  function mount() {
    var here = document.querySelector('[data-account]');
    if (!here && !rd(HINT)) return;
    paint();
    load().catch(function () {
      paint('fail', 'אי אפשר להתחבר כרגע. ייתכן שהרשת או הסינון במכשיר חוסמים את Google. ההתקדמות ממשיכה להישמר בדפדפן הזה.');
    });
<<<<<<< Updated upstream
    wrap.appendChild(panel);
  }

  /* אם העיצוב מספק מקום משלו לכפתור (data-luria-sync), יושבים בו;
     אחרת נשארים בפינה. כדי להעביר את הכפתור לפריסה: להוסיף data-luria-sync לאלמנט הרצוי. */
  function slot() {
    var el = document.querySelector('[data-luria-sync]');
    if (el) return el;
    var nav = document.querySelector('.top .nav');
    return null;
  }

  function ui() {
    if (wrap) return;
    css();
    wrap = document.createElement('div');
    var into = slot();
    wrap.className = 'lsync ' + (into ? 'is-inline' : 'is-fixed');
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lsync-b';
    btn.addEventListener('click', function () {
      if (user) { panelOn(); return; }
      signIn();
    });
    wrap.appendChild(btn);
    (into || document.body).appendChild(wrap);
    paint('off');
    var hint = rd(HINT);
    if (hint) load().then(function (x) {
      x.a.getRedirectResult(x.auth).catch(function () {});
      x.a.onAuthStateChanged(x.auth, onUser);
    }).catch(function () { paint('off'); });
=======
>>>>>>> Stashed changes
  }

  /* ---------------------------------------------------- התחברות */
  var ERR = {
    'auth/popup-closed-by-user': '',
    'auth/cancelled-popup-request': '',
    'auth/popup-blocked': 'הדפדפן חסם את חלון ההתחברות. אפשרו חלונות קופצים לאתר הזה ולחצו שוב.',
    'auth/unauthorized-domain': 'ההתחברות עוד לא הופעלה בכתובת הזאת.',
    'auth/network-request-failed': 'אין חיבור ל-Google כרגע. בדקו את הרשת ולחצו שוב.'
  };
  function signIn() {
    if (!fb) { paint('load'); mount(); return; }
    var p = new fb.a.GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    paint('busy');
    fb.a.signInWithPopup(fb.auth, p).catch(function (e) {
      var c = (e && e.code) || '';
      paint(user ? 'on' : 'off', c in ERR ? ERR[c] : 'ההתחברות לא הצליחה. אפשר לנסות שוב.');
    });
  }

  function onUser(u) {
    user = u || null;
    savedAt = null;
    if (user) {
      wr(HINT, '1');
      paint('on');
      sync();
    } else {
      try { localStorage.removeItem(HINT); } catch (e) {}
      paint('off');
    }
  }

  document.addEventListener('click', function (e) {
    if (!e.target.closest) return;
    if (e.target.closest('[data-acc-in]')) signIn();
    if (e.target.closest('[data-acc-out]') && fb) {
      push();
      fb.a.signOut(fb.auth);
    }
  });
  window.addEventListener('luria:page', mount);

  /* ---------------------------------------------------- מעקב אחרי שינויים */
  try {
    var origSet = Storage.prototype.setItem, origRem = Storage.prototype.removeItem;
    Storage.prototype.setItem = function (k, v) {
      origSet.call(this, k, v);
      if (this === window.localStorage && !busy && !applying && typeof k === 'string') hook(k, v);
    };
    Storage.prototype.removeItem = function (k) {
      origRem.call(this, k);
      if (this === window.localStorage && !busy && !applying) schedulePush();
    };
  } catch (e) {}

  function hook(k, v) {
    var t = Date.now(), id;
    var fast = false;
    if (k.indexOf(P) === 0) { id = k.slice(P.length); setMeta(id, 'pt', t); }
    else if (k.indexOf(D) === 0) { id = k.slice(D.length); setMeta(id, 'dt', t); fast = true; }
    else if (k === NOW) {
      var m = meta(); m.now = m.now || {}; m.now.nt = t;
      busy = true; wr(META, JSON.stringify(m)); busy = false;
    } else return;
    if (user) schedulePush(fast);
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden' && user && (pushing || pushTimer)) push();
  });
  window.addEventListener('pagehide', function () { if (user) push(); });

  mount();
})();
