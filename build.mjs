#!/usr/bin/env node
/**
 * build.mjs — בונה את האתר הסטטי מתוך data/lessons.json
 *
 * הרצה:  node build.mjs
 * פלט:   index.html, t/<slug>.html, l/<id>.html, sitemap.xml, robots.txt, 404.html
 *
 * אין צורך בהתקנות. כל שיעור חדש = קובץ שמע בתיקיית audio/ + רשומה ב-data/lessons.json,
 * ואז `node build.mjs`.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const data = JSON.parse(readFileSync(join(ROOT, 'data/lessons.json'), 'utf8'));
const site = data.site || {};
const BASE = (site.url || 'https://luria.avihaydigital.com').replace(/\/$/, '');
const topics = (data.topics || []).slice();
const lessons = (data.lessons || [])
  .slice()
  .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.id).localeCompare(String(b.id)));
const demo = data.demoLesson || null;
const videos = (data.videos || []).slice();

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const HEB = ['א','ב','ג','ד','ה','ו','ז','ח','ט','י','יא','יב','יג','יד','טו','טז','יז','יח','יט','כ','כא','כב','כג','כד','כה'];
const hebNum = (i) => HEB[i] || String(i + 1);

const slugify = (s) =>
  String(s)
    .toLowerCase()
    .trim()
    .replace(/['"׳״]/g, '')
    .replace(/[^a-z0-9\u0590-\u05FF]+/g, '-')
    .replace(/^-+|-+$/g, '');

const topicOf = (name) => topics.find((t) => t.name === name) || null;
const topicSlug = (t) => t.slug || slugify(t.name);
const topicHref = (t, prefix = '') => `${prefix}t/${topicSlug(t)}.html`;
const lessonHref = (l, prefix = '') => `${prefix}l/${l.id}.html`;

const fmtDur = (sec) => {
  if (!sec) return '';
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  if (h) return `${h}:${String(m).padStart(2, '0')} שע׳`;
  return `${m} דק׳`;
};

const fmtDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso + 'T12:00:00');
  if (isNaN(d)) return iso;
  return d.toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' });
};

/* ---------------------------------------------------------------- shell */

function shell({ title, desc, canonical, body, prefix = '', bodyClass = '', extraHead = '', noindex = false }) {
  const fullTitle = title ? `${title} · ${site.name}` : `${site.name} · ${site.tagline || ''}`;
  return `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(desc || site.description || '')}">
<link rel="canonical" href="${esc(canonical || BASE + '/')}">
${noindex ? '<meta name="robots" content="noindex,follow">' : '<meta name="robots" content="index,follow">'}
<meta name="theme-color" content="#0a7aa6">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(site.name)}">
<meta property="og:title" content="${esc(fullTitle)}">
<meta property="og:description" content="${esc(desc || site.description || '')}">
<meta property="og:url" content="${esc(canonical || BASE + '/')}">
<meta property="og:locale" content="he_IL">
<meta name="twitter:card" content="summary">
<link rel="icon" href="${prefix}assets/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="${prefix}assets/icon.svg">
<link rel="manifest" href="${prefix}manifest.webmanifest">
<link rel="preload" href="${prefix}fonts/noto-serif-hebrew-hebrew-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${prefix}fonts/assistant-hebrew-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${prefix}fonts/ruhl-he-900.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${prefix}assets/style.css?v=6">
${extraHead}
</head>
<body class="${bodyClass}">
${body}
<script src="${prefix}assets/app.js?v=3" defer></script>
</body>
</html>
`;
}

const header = (prefix = '') => `<header class="top" id="topbar">
  <div class="wrap top-in">
    <a class="brand" href="${prefix}index.html">
      <span class="mark" aria-hidden="true"></span>
      <span class="brand-txt">${esc(site.name)}</span>
    </a>
    <nav class="nav" aria-label="ניווט ראשי">
      <a href="${prefix}index.html#topics">נושאים</a>
      <a href="${prefix}index.html#lessons">שיעורים</a>
      <a href="${prefix}videos.html">וידאו</a>
      <a href="${prefix}index.html#about">אודות</a>
    </nav>
  </div>
</header>`;

const footer = (prefix = '') => `<footer class="foot">
  <div class="wrap">
    <p class="foot-name">${esc(site.name)}</p>
    <p class="foot-sub">${esc(site.footer || 'שיעורים מוקלטים, מסודרים לפי נושאים, עם סיכום כתוב לכל שיעור.')}</p>
    <p class="foot-min">${esc(site.rav || '')}</p>
    <p class="foot-min"><a href="/legal.html" style="color:inherit">נגישות, פרטיות ותנאים</a></p>
  </div>
</footer>`;

const divider = `<div class="divider" aria-hidden="true"><span></span></div>`;

/* ---------------------------------------------------------------- player */

function player(l, prefix = '') {
  if (!l.audio) {
    return `<div class="player is-empty">
      <div class="row">
        <span class="pbtn" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg></span>
        <div class="seek-static"><span class="cap">כאן יופיע נגן ההקלטה</span></div>
      </div>
    </div>`;
  }
  const dur = l.duration ? fmtDur(l.duration) : '';
  return `<div class="player" data-player data-id="${esc(l.id)}" data-src="${prefix}${esc(l.audio)}" data-title="${esc(l.title)}">
    <div class="row">
      <button class="pbtn" type="button" data-act="toggle" aria-label="נגן או השהה">
        <svg class="ic-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>
        <svg class="ic-pause" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.4v14H7zM13.6 5H17v14h-3.4z"/></svg>
      </button>
      <div class="seek">
        <input type="range" min="0" max="1000" value="0" step="1" aria-label="מיקום בהקלטה" data-act="seek">
        <div class="times"><time data-cur>0:00</time><time data-tot>${dur ? '' : '0:00'}</time></div>
      </div>
    </div>
    <div class="row row2">
      <button class="chipbtn" type="button" data-act="back" aria-label="אחורה 15 שניות">‑15</button>
      <button class="chipbtn" type="button" data-act="fwd" aria-label="קדימה 15 שניות">+15</button>
      <button class="chipbtn" type="button" data-act="rate" aria-label="מהירות השמעה">1×</button>
      <button class="chipbtn ghost" type="button" data-act="listened" aria-pressed="false">סמנו כשמעתי</button>
      <a class="chipbtn ghost dl" href="${prefix}${esc(l.audio)}" download>הורדה</a>
    </div>
  </div>`;
}

/* ---------------------------------------------------------------- summary */

function summaryHTML(l) {
  const s = l.summary || {};
  const parts = [];
  if (s.lead) parts.push(`<p class="lead">${esc(s.lead)}</p>`);
  for (const sec of s.sections || []) {
    parts.push(`<h3>${esc(sec.h)}</h3>`);
    for (const p of sec.p || []) parts.push(`<p>${esc(p)}</p>`);
  }
  if (s.points && s.points.length) {
    parts.push(`<h3>נקודות לזכירה</h3><ul class="points">${s.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>`);
  }
  return parts.join('\n');
}

function sourcesHTML(l) {
  const list = l.sources || [];
  const files = l.files || [];
  if (!list.length && !files.length) return '';
  const body = list
    .map(
      (s) => `<article class="src">
      <h3>${esc(s.title)}</h3>
      ${s.ref ? `<p class="srcref">${esc(s.ref)}</p>` : ''}
      ${s.url ? `<p class="srcurl"><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.urlLabel || s.url)}</a></p>` : ''}
      ${(s.p || []).map((p) => `<p>${esc(p)}</p>`).join('')}
    </article>`
    )
    .join('\n');
  const dl = files.length
    ? `<ul class="files">${files
        .map((f) => `<li><a href="${esc(f.path)}" download>${esc(f.name)}</a><span>${esc(f.kind || '')}</span></li>`)
        .join('')}</ul>`
    : '';
  return `<section class="sources" id="sources">
    <h2>הצגת מקורות</h2>
    <p class="srcintro">המקורות שהשיעור עומד עליהם, כפי שנאמרו בשיעור.</p>
    ${body}
    ${dl}
  </section>`;
}

/* ---------------------------------------------------------------- lesson page */

function lessonPage(l, prefix = '', opts = {}) {
  const idx = lessons.findIndex((x) => x.id === l.id);
  const prev = idx > 0 ? lessons[idx - 1] : null;
  const next = idx >= 0 && idx < lessons.length - 1 ? lessons[idx + 1] : null;
  const t = topicOf(l.topic);
  const kicker = [l.topic, opts.demo ? 'תצוגת דוגמה' : idx >= 0 ? `שיעור ${hebNum(idx)}` : ''].filter(Boolean).join(' · ');
  const metaBits = [l.date ? fmtDate(l.date) : '', l.duration ? fmtDur(l.duration) : ''].filter(Boolean);
  const banner = opts.demo
    ? `<div class="demo-note" role="note"><b>תצוגת דוגמה.</b> הדף הזה ממחיש איך ייראה כל שיעור באתר — עם נגן, סיכום מלא וניווט. אין כאן תוכן אמיתי של שיעור.</div>`
    : '';

  const body = `${header(prefix)}
<main class="wrap">
  <article class="lesson">
    ${banner}
    <p class="kicker">${esc(kicker)}</p>
    <h1>${esc(l.title)}</h1>
    ${metaBits.length ? `<p class="meta">${esc(metaBits.join(' · '))}</p>` : ''}
    ${player(l, prefix)}
    ${l.pending ? `<div class="pending-note">הסיכום והמקורות של השיעור הזה בעבודה, ויופיעו כאן בקרוב. בינתיים אפשר לשמוע את ההקלטה.</div>` : ''}
    ${l.pending ? '' : `<section class="summary">
      <h2>מה נאמר בשיעור</h2>
      ${summaryHTML(l) || '<p class="lead">הסיכום יופיע כאן.</p>'}
    </section>`}
    ${sourcesHTML(l)}
    <nav class="pager" aria-label="ניווט בין שיעורים">
      ${prev ? `<a class="pg" href="${lessonHref(prev, prefix)}"><small>הקודם</small><b>${esc(prev.title)}</b></a>` : '<span></span>'}
      ${next ? `<a class="pg nx" href="${lessonHref(next, prefix)}"><small>הבא</small><b>${esc(next.title)}</b></a>` : '<span></span>'}
    </nav>
    <p class="backlink"><a href="${prefix}index.html">← חזרה לכל השיעורים</a>${t ? ` · <a href="${topicHref(t, prefix)}">${esc(t.name)}</a>` : ''}</p>
  </article>
</main>
${footer(prefix)}`;

  return shell({
    title: l.title,
    desc: (l.summary && l.summary.lead) || l.title,
    canonical: `${BASE}/l/${l.id}.html`,
    body,
    prefix,
    bodyClass: 'page-lesson',
    noindex: !!opts.demo,
  });
}

/* ---------------------------------------------------------------- rows */

function lessonRow(l, i, prefix = '') {
  const t = topicOf(l.topic);
  return `<a class="lrow" href="${lessonHref(l, prefix)}" data-lesson-row data-search="${esc([l.title, l.topic].filter(Boolean).join(' '))}">
    <span class="lno">${hebNum(i)}</span>
    <span class="lmain">
      <span class="ltitle">${esc(l.title)}</span>
      <span class="lsub">${esc([t ? t.name : l.topic, l.date ? fmtDate(l.date) : ''].filter(Boolean).join(' · '))}</span>
      <span class="lbar" aria-hidden="true"><i data-progress="${esc(l.id)}"></i></span>
    </span>
    <span class="ldur">${l.duration ? fmtDur(l.duration) : ''}</span>
  </a>`;
}

/* ---------------------------------------------------------------- index */

const latest = lessons.slice(-6).reverse();

const topicsSection = topics.length
  ? `<div class="cards">${topics
      .map((t, i) => {
        const n = lessons.filter((l) => l.topic === t.name).length;
        return `<a class="card" href="${topicHref(t)}">
          <span class="cnum" aria-hidden="true">${hebNum(i)}</span>
          <h3>${esc(t.name)}</h3>
          ${t.desc ? `<p>${esc(t.desc)}</p>` : ''}
          <span class="ccount">${n ? `${n} שיעורים` : 'בקרוב'}</span>
        </a>`;
      })
      .join('')}</div>`
  : `<div class="empty">
      <p class="empty-t">הנושאים ייבנו כאן.</p>
      <p>כל שיעור שיתווסף ייכנס אוטומטית לנושא שלו, עם נגן וסיכום. בינתיים אפשר לראות <a href="l/demo.html">איך ייראה שיעור</a>.</p>
    </div>`;

const lessonsSection = lessons.length
  ? `<div class="searchbar"><input type="search" id="q" placeholder="חיפוש לפי שם שיעור או נושא" aria-label="חיפוש שיעור" autocomplete="off"></div>
     <div class="lrows" id="rows">${lessons.map((l, i) => lessonRow(l, i)).join('')}</div>
     <p class="none-msg" id="none" hidden>לא נמצאו שיעורים מתאימים.</p>`
  : `<div class="empty">
      <p class="empty-t">השיעור הראשון בדרך.</p>
      <p>ברגע שהרב יעלה שיעור, הוא יופיע כאן עם הקלטה וסיכום מלא. <a href="l/demo.html">תצוגת דוגמה של שיעור ←</a></p>
    </div>`;

/* ---------------------------------------------------------------- video */

function videoCard(v, lazy = true) {
  return `<article class="vcard">
    <div class="vframe"><iframe src="https://www.youtube.com/embed/${esc(v.yt)}" title="${esc(v.title)}" loading="lazy" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div>
    <h3><a href="v/${esc(v.yt)}.html">${esc(v.title)}</a></h3>
    <p class="vmeta">${esc(v.topic || '')}${v.summary ? ' · יש סיכום ומקורות' : ''}</p>
  </article>`;
}

const videoSection = videos.length
  ? `<section class="sec wrap" id="video">
    <div class="sec-head">
      <p class="eyebrow">וידאו</p>
      <h2>באורי שירים</h2>
      <p class="sec-lead">שיעורים מצולמים של הרב, כל שיעור סביב שיר אחד — אפשר לצפות כאן בלי לצאת מהאתר.</p>
    </div>
    <div class="vgrid">${videos.slice(0, 3).map((v) => videoCard(v)).join('')}</div>
    <p class="morelink"><a href="videos.html">לכל ${videos.length} השיעורים בוידאו ←</a></p>
  </section>
  ${divider}`
  : '';



function nextMeetingHTML(prefix = '') {
  const today = new Date().toISOString().slice(0, 10);
  let best = null;
  for (const t of topics) {
    const sch = t.schedule;
    if (!sch || !sch.meetings) continue;
    for (const m of sch.meetings) {
      if (!m.date || m.date < today) continue;
      if (!best || m.date < best.meeting.date) best = { topic: t, meeting: m, sch };
    }
  }
  if (!best) return '';
  const { topic: t, meeting: m, sch } = best;
  const [y, mo, dd] = m.date.split('-');
  const hebDate = new Date(m.date + 'T12:00:00').toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });
  return `<div class="next-lesson">
    <p class="nl-k">השיעור הבא · ${esc(t.name)}</p>
    <p class="nl-date"><b>${esc(m.heb || '')}</b> <time datetime="${esc(m.date)}">${dd}.${mo}.${y}</time><span class="nl-heb">${esc(hebDate)}</span></p>
    <p class="nl-title">${esc(m.title || '')}</p>
    <p class="nl-meta">${[sch.when, sch.where].filter(Boolean).map((x) => esc(x)).join(' · ')}</p>
    <a class="nl-link" href="${topicHref(t, prefix)}">לכל מועדי הסדרה ←</a>
  </div>`;
}

const indexBody = `${header('')}
<header class="hero">
  <div class="hero-glow" aria-hidden="true"></div>
  <div class="hero-rings" aria-hidden="true"><svg viewBox="0 0 760 200" fill="none"><g stroke="#0a7aa6" stroke-width="1.2"><path d="M380 200V96a44 44 0 0 1 88 0v104" opacity=".28"/><path d="M352 200V96a72 72 0 0 1 144 0v104" opacity=".22"/><path d="M324 200V96a100 100 0 0 1 200 0v104" opacity=".16"/><path d="M296 200V96a128 128 0 0 1 256 0v104" opacity=".11"/><path d="M268 200V96a156 156 0 0 1 312 0v104" opacity=".07"/></g></svg></div>
  <div class="hero-in">
    <div class="hero-portrait"><img src="assets/img/rav.webp" alt="${esc(site.rav || 'הרב אב״י לוריא')}" width="480" height="480" fetchpriority="high"></div>
    <p class="kicker">${esc(site.rav || '')}</p>
    <h1>${esc(site.title || site.name)}</h1>
    <p class="tag">${esc(site.tagline || '')}</p>
    <p class="hero-stats"><b>${lessons.length}</b> שיעורים · <b>${topics.length}</b> נושאים</p>
    <a class="cta" href="#lessons">${lessons.length ? 'לשיעורים' : 'מה יש כאן'} <span aria-hidden="true">↓</span></a>
    ${nextMeetingHTML('')}
  </div>
</header>
<main>
  <section class="sec wrap" id="topics">
    <div class="sec-head">
      <p class="eyebrow">המסגרת</p>
      <h2>נושאים</h2>
      <p class="sec-lead">השיעורים מסודרים לפי נושאים, כדי שאפשר יהיה לחזור לרצף אחד בלי לחפש.</p>
    </div>
    ${topicsSection}
  </section>
  ${divider}
  <section class="sec wrap" id="lessons">
    <div class="sec-head">
      <p class="eyebrow">ההקלטות</p>
      <h2>שיעורים</h2>
      <p class="sec-lead">לכל שיעור הקלטה מלאה, וסיכום כתוב של מה שנאמר בו — לפי הסדר שבו נאמר.</p>
    </div>
    ${lessonsSection}
  </section>
  ${divider}
  ${videoSection}
  <section class="sec wrap" id="about">
    <div class="sec-head">
      <p class="eyebrow">על האתר</p>
      <h2>מה יש כאן</h2>
    </div>
    <div class="about">
      <p>${esc(site.about || '')}</p>
      <ul class="about-list">
        <li><b>הקלטה מלאה</b> של כל שיעור, שאפשר לשמוע באתר או להוריד.</li>
        <li><b>סיכום כתוב</b> שמסדר את השיעור לפי מהלכו, לא לפי קיצור.</li>
        <li><b>נושאים ורצף</b>, כדי לחזור לשיעור קודם ולמצוא את מקומכם.</li>
      </ul>
    </div>
  </section>
</main>
${footer('')}`;

const indexHTML = shell({
  title: '',
  desc: site.description || '',
  canonical: `${BASE}/`,
  body: indexBody,
  bodyClass: 'page-home',
  extraHead: `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: site.name,
    description: site.description || '',
    url: BASE + '/',
    inLanguage: 'he',
    about: { '@type': 'Person', name: site.rav || '' },
  })}</script>`,
});

/* ---------------------------------------------------------------- topic page */


function scheduleHTML(t, prefix = '') {
  const sch = t.schedule;
  const poster = t.poster
    ? `<figure class="sched-poster"><picture><source srcset="${prefix}${esc(t.poster.src)}" type="image/webp"><img src="${prefix}${esc(t.poster.jpg || t.poster.src)}" alt="${esc(t.poster.alt || '')}" loading="lazy" width="1200" height="670"></picture></figure>`
    : '';
  if (!sch || !sch.meetings || !sch.meetings.length) return poster ? `<section class="sched">${poster}</section>` : '';
  const today = new Date().toISOString().slice(0, 10);
  let nextIdx = sch.meetings.findIndex((m) => m.date >= today);
  const rows = sch.meetings.map((m, i) => {
    const [y, mo, dd] = m.date.split('-');
    return `<li class="sched-row${i === nextIdx ? ' is-next' : ''}">
      <span class="sched-date"><b>${esc(m.heb || '')}</b><time datetime="${esc(m.date)}">${dd}.${mo}.${y}</time></span>
      <span class="sched-title">${esc(m.title || '')}</span>
      ${i === nextIdx ? '<span class="sched-badge">המפגש הבא</span>' : ''}
    </li>`;
  }).join('');
  return `<section class="sched" aria-labelledby="sched-h">
    <div class="sched-inner">
      ${poster}
      <div class="sched-col">
        <h2 id="sched-h">מועדי המפגשים</h2>
        ${sch.when ? `<p class="sched-when">${esc(sch.when)}</p>` : ''}
        ${sch.where ? `<p class="sched-where">${esc(sch.where)}</p>` : ''}
        <ol class="sched-list">${rows}</ol>
      </div>
    </div>
  </section>`;
}

function topicPage(t) {
  const its = lessons.filter((l) => l.topic === t.name);
  const body = `${header('../')}
<main class="wrap">
  <div class="tpage-head">
    <p class="kicker">נושא</p>
    <h1>${esc(t.name)}</h1>
    ${t.desc ? `<p class="tag">${esc(t.desc)}</p>` : ''}
    <p class="meta">${its.length ? `${its.length} שיעורים` : 'השיעורים בנושא הזה בדרך'}</p>
  </div>
  ${scheduleHTML(t, '../')}
  ${its.length ? `<div class="lrows">${its.map((l, i) => lessonRow(l, i, '../')).join('')}</div>` : `<div class="empty"><p class="empty-t">עוד אין שיעורים בנושא הזה.</p></div>`}
  <p class="backlink"><a href="../index.html#topics">← כל הנושאים</a></p>
</main>
${footer('../')}`;
  return shell({
    title: t.name,
    desc: t.desc || `${t.name} — ${site.name}`,
    canonical: `${BASE}/t/${topicSlug(t)}.html`,
    body,
    prefix: '../',
    bodyClass: 'page-topic',
  });
}

function videoPage(v) {
  const body = `${header('../')}
<main class="wrap">
  <article class="lesson">
    <p class="kicker">וידאו · ${esc(v.topic || '')}</p>
    <h1>${esc(v.title)}</h1>
    <div class="vframe wide"><iframe src="https://www.youtube.com/embed/${esc(v.yt)}" title="${esc(v.title)}" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div>
    ${v.summary ? `<section class="summary"><h2>מה נאמר בשיעור</h2>${summaryHTML(v)}</section>` : '<p class="pending-note">הסיכום והמקורות של השיעור הזה בעבודה.</p>'}
    ${sourcesHTML(v)}
    <p class="backlink"><a href="../videos.html">← לכל שיעורי הווידאו</a></p>
  </article>
</main>
${footer('../')}`;
  return shell({
    title: v.title,
    desc: (v.summary && v.summary.lead) || v.title,
    canonical: `${BASE}/v/${v.yt}.html`,
    body,
    prefix: '../',
    bodyClass: 'page-lesson page-video',
  });
}

/* ---------------------------------------------------------------- write */

const out = (rel, content) => {
  const p = join(ROOT, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content);
  return rel;
};

const written = [];
written.push(out('index.html', indexHTML));
for (const t of topics) written.push(out(`t/${topicSlug(t)}.html`, topicPage(t)));
for (const l of lessons) written.push(out(`l/${l.id}.html`, lessonPage(l, '../')));
if (demo) written.push(out('l/demo.html', lessonPage(demo, '../', { demo: true })));

for (const v of videos) written.push(out(`v/${v.yt}.html`, videoPage(v)));

if (videos.length) {
  written.push(
    out(
      'videos.html',
      shell({
        title: 'באורי שירים · וידאו',
        desc: 'שיעוריו המצולמים של הרב אב״י לוריא — ביאור לשירים, לצפייה באתר.',
        canonical: `${BASE}/videos.html`,
        body: `${header('')}
<main>
  <section class="sec wrap">
    <div class="tpage-head">
      <p class="eyebrow">וידאו</p>
      <h1>באורי שירים</h1>
      <p class="tag">${videos.length} שיעורים מצולמים, כל אחד סביב שיר אחד — לצפייה ישירה כאן.</p>
    </div>
    <div class="vgrid">${videos.map((v) => videoCard(v)).join('')}</div>
    <p class="backlink"><a href="index.html">← לעמוד הראשי</a></p>
  </section>
</main>
${footer('')}`,
        bodyClass: 'page-videos',
      })
    )
  );
}

// 404
written.push(
  out(
    '404.html',
    shell({
      title: 'הדף לא נמצא',
      desc: 'הדף שחיפשתם לא קיים.',
      canonical: `${BASE}/404.html`,
      noindex: true,
      body: `${header('/')}
<main class="wrap"><div class="tpage-head"><p class="kicker">404</p><h1>הדף לא נמצא</h1><p class="tag">אולי הקישור השתנה. אפשר לחזור לעמוד הראשי ולמצוא את השיעור לפי נושא.</p><p class="backlink"><a href="/index.html">← לעמוד הראשי</a></p></div></main>
${footer('/')}`,
    })
  )
);

// sitemap
const urls = [
  { loc: `${BASE}/`, pri: '1.0' },
  ...topics.map((t) => ({ loc: `${BASE}/t/${topicSlug(t)}.html`, pri: '0.8' })),
  ...lessons.map((l) => ({ loc: `${BASE}/l/${l.id}.html`, pri: '0.7', last: l.date })),
  ...(videos.length ? [{ loc: `${BASE}/videos.html`, pri: '0.8' }] : []),
  ...videos.filter((v) => v.summary).map((v) => ({ loc: `${BASE}/v/${v.yt}.html`, pri: '0.6' })),
];
written.push(
  out(
    'sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (u) =>
      `<url><loc>${esc(u.loc)}</loc>${u.last ? `<lastmod>${esc(u.last)}</lastmod>` : ''}<priority>${u.pri}</priority></url>`
  )
  .join('\n')}
</urlset>
`
  )
);

written.push(
  out(
    'robots.txt',
    `User-agent: *
Allow: /
Disallow: /l/demo.html
Sitemap: ${BASE}/sitemap.xml
`
  )
);

written.push(
  out(
    'manifest.webmanifest',
    JSON.stringify(
      {
        name: site.name,
        short_name: site.short || 'שיעורים',
        description: site.description || '',
        lang: 'he',
        dir: 'rtl',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#0b0d12',
        theme_color: '#0b0d12',
        icons: [{ src: '/assets/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
      },
      null,
      2
    ) + '\n'
  )
);

console.log(`built ${written.length} files · ${lessons.length} lessons · ${topics.length} topics${demo ? ' · demo page' : ''}`);
for (const w of written) console.log('  ' + w);
