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
