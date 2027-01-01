/* שיעורי הרב אב״י לוריא: התחברות עם גוגל ושמירת ההתקדמות בין מכשירים.
   קובץ עצמאי. אינו נוגע בעיצוב ואינו משנה את app.js:
   הוא קורא וכותב את אותם מפתחות localStorage שהנגן כבר משתמש בהם
   (luria:pos:<id>, luria:done:<id>, luria:now), ומסנכרן אותם לחשבון המשתמש.
   אנונימי = אפס בקשות רשת. Firebase נטען רק אחרי לחיצה או כשכבר יש התחברות. */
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
  var META = 'luria:syncmeta', HINT = 'luria:sync', ONCE = 'luria:synced';

  var busy = false;          // כותב בעצמו, לא לתעד זמנים
  var fb = null;             // מודולי Firebase אחרי טעינה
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
    clearTimeout(pushTimer);
    pushTimer = setTimeout(push, fast ? 3000 : 45000);
  }
  function push() {
    if (!user || !fb) return;
    clearTimeout(pushTimer);
    var items = collect(), now = nowLocal();
    pushing++;
    fb.s.setDoc(fb.s.doc(fb.db, 'users', user.uid), {
      items: items,
      now: now,
      name: user.displayName || '',
      photo: user.photoURL || '',
      updated: fb.s.serverTimestamp()
    }, { merge: true }).catch(function () {}).then(function () {
      pushing--;
    });
  }

  /* ---------------------------------------------------- טעינת Firebase */
  function load() {
    if (fb) return fb;
    fb = Promise.all([
      import(SDK + 'firebase-app.js'),
      import(SDK + 'firebase-auth.js'),
      import(SDK + 'firebase-firestore.js')
    ]).then(function (m) {
      var app = m[0].initializeApp(CFG);
      var auth = m[1].getAuth(app);
      var db = m[2].initializeFirestore(app, {
        localCache: m[2].persistentLocalCache({ tabManager: m[2].persistentMultipleTabManager() })
      });
      return { a: m[1], s: m[2], auth: auth, db: db };
    });
    return fb;
  }

  /* ---------------------------------------------------- מהחשבון למכשיר */
  function sync() {
    if (!user || !fb) return;
    var ref = fb.s.doc(fb.db, 'users', user.uid);
    fb.s.getDoc(ref).then(function (snap) {
      var data = snap.exists() ? (snap.data() || {}) : {};
      var local = collect();
      var merged = merge(local, data.items || {});
      var changed = apply(merged, data.now || null);
      return fb.s.setDoc(ref, {
        items: merged,
        now: data.now && data.now.nt ? data.now : nowLocal(),
        name: user.displayName || '',
        photo: user.photoURL || '',
        updated: fb.s.serverTimestamp()
      }, { merge: true }).then(function () {
        if (changed && !sessionStorage.getItem(ONCE)) {
          try { sessionStorage.setItem(ONCE, '1'); } catch (e) {}
          location.reload();
        }
      });
    }).catch(function (e) {
      paint('error', e);
    });
  }

  /* ---------------------------------------------------- ממשק קטן */
  var wrap, btn, panel, note, styles = false;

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
    }
    if (err) {
      if (!note) { note = document.createElement('p'); note.className = 'lsync-err'; wrap.appendChild(note); }
      note.textContent = err;
    } else if (note) { note.textContent = ''; }
  }

  function panelOn() {
    css();
    if (panel) { panel.remove(); panel = null; return; }
    panel = document.createElement('div');
    panel.className = 'lsync-p';
    panel.innerHTML = '<p>ההתקדמות נשמרת בחשבון Google שלך: אילו שיעורים שמעתם ואיפה עצרתם. רק זה נשמר.</p>' +
      '<button type="button">התנתקות</button>';
    panel.querySelector('button').addEventListener('click', function () {
      panel.remove(); panel = null;
      if (fb) fb.a.signOut(fb.auth);
    });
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
  }

  /* ---------------------------------------------------- התחברות */
  function signIn() {
    paint('busy');
    load().then(function (x) {
      var p = new x.a.GoogleAuthProvider();
      p.setCustomParameters({ prompt: 'select_account' });
      return x.a.signInWithPopup(x.auth, p).catch(function (e) {
        var c = (e && e.code) || '';
        if (c === 'auth/popup-blocked' || c === 'auth/operation-not-supported-in-this-environment') {
          return x.a.signInWithRedirect(x.auth, p);
        }
        throw e;
      }).then(function () {
        x.a.onAuthStateChanged(x.auth, onUser);
      });
    }).catch(function (e) {
      var c = (e && e.code) || '';
      paint('off', c === 'auth/unauthorized-domain' ? 'ההתחברות אינה זמינה כרגע באתר הזה.' :
        c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request' ? '' :
        'ההתחברות לא הצליחה. אפשר לנסות שוב.');
      if (!c || (c !== 'auth/popup-closed-by-user' && c !== 'auth/cancelled-popup-request')) {
        setTimeout(function () { paint(user ? 'on' : 'off'); }, 6000);
      }
    });
  }

  function onUser(u) {
    if (u) {
      user = u;
      wr(HINT, '1');
      paint('on');
      sync();
    } else {
      user = null;
      try { localStorage.removeItem(HINT); } catch (e) {}
      paint('off');
    }
  }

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
      busy = true; wr(META, JSON.stringify(m)); busy = false; fast = true;
    } else return;
    if (user) schedulePush(fast);
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden' && user && (pushing || pushTimer)) push();
  });
  window.addEventListener('pagehide', function () { if (user) push(); });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ui);
  else ui();
})();
