#!/usr/bin/env node
/**
 * build.mjs — בונה את האתר הסטטי מתוך data/lessons.json
 *
 * הרצה:  node build.mjs
 * פלט:   index.html, lessons.html, videos.html, t/<slug>.html, l/<id>.html, v/<yt>.html,
 *        assets/playlist.js, sitemap.xml, robots.txt, manifest.webmanifest, 404.html
 *
 * אין צורך בהתקנות. כל שיעור חדש = קובץ שמע בתיקיית audio/ + רשומה ב-data/lessons.json,
 * ואז `node build.mjs`. המיון לנושאי תוכן נעשה ב-subjects.mjs, אוטומטית לפי הכותרת.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SUBJECTS, FALLBACK, OVERRIDE, RULES, POETS, POET_REST } from './subjects.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const data = JSON.parse(readFileSync(join(ROOT, 'data/lessons.json'), 'utf8'));
const site = data.site || {};
const AUDIO_BASE = 'https://audio.avihaydigital.com/';
const BASE = (site.url || 'https://luria.avihaydigital.com').replace(/\/$/, '');
const frames = (data.topics || []).slice(); // המסגרות שבהן נמסרו השיעורים
const demo = data.demoLesson || null;
const RAV = 'הרב אב״י לוריא';

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const slugify = (s) =>
  String(s)
    .toLowerCase()
    .trim()
    .replace(/['"׳״]/g, '')
    .replace(/[^a-z0-9\u0590-\u05FF]+/g, '-')
    .replace(/^-+|-+$/g, '');

const count = (n, one, two, many) => (n === 1 ? one : n === 2 ? two : `${n} ${many}`);
const nLessons = (n) => count(n, 'שיעור אחד', 'שני שיעורים', 'שיעורים');
const nVideos = (n) => count(n, 'סרטון אחד', 'שני סרטונים', 'סרטונים');

const fmtDur = (sec) => {
  if (!sec) return '';
  const total = Math.round(sec / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m} דקות`;
  const hh = h === 1 ? 'שעה' : h === 2 ? 'שעתיים' : `${h} שעות`;
  return m ? `${hh} ו־${m} דק׳` : hh;
};

const fmtDate = (iso, opt = { day: 'numeric', month: 'long', year: 'numeric' }) => {
  if (!iso) return '';
  const d = new Date(iso + 'T12:00:00');
  return isNaN(d) ? iso : d.toLocaleDateString('he-IL', opt);
};

/* ---------------------------------------------------------------- content model */

const unsorted = [];
function subjectSlug(l) {
  const known = (s) => SUBJECTS.find((x) => x.slug === s || x.name === s);
  const manual = known(OVERRIDE[l.id]) || known(l.subject);
  if (manual) return manual.slug;
  const hit = RULES.find(([re]) => re.test(l.title || ''));
  if (hit) return hit[1];
  unsorted.push(l);
  return FALLBACK.slug;
}

/* ניקוי תצוגה של כותרות שהגיעו מיוטיוב. הנתונים עצמם לא משתנים */
const cleanTitle = (t) =>
  String(t || '')
    .replace(/(\s*·\s*){2,}/g, ' · ')
    .replace(/^[\s:·-]+/, '')
    .replace(/\s+מאת\s*$/, '')
    .replace(/\s*!!\s*·\s*/, '! ')
    .replace(/(\S)- /g, '$1 - ')
    .replace(/ - /g, ' – ')
    .replace(/\s*\/\s*/g, ' / ')
    .replace(/ · /g, '\u00a0· ')
    .trim();

const byDate = (a, b) =>
  String(a.date || '').localeCompare(String(b.date || '')) || String(a.id).localeCompare(String(b.id), 'en', { numeric: true });

/* אורך בשניות לשיעורים שאין להם duration ב-lessons.json. ערך ב-lessons.json תמיד קודם */
const DUR = JSON.parse(readFileSync(join(ROOT, 'durations.json'), 'utf8'));

const rawLessons = (data.lessons || [])
  .slice()
  .sort(byDate)
  .map((l) => ({ ...l, duration: l.duration || DUR[l.id] || 0, sub: subjectSlug(l) }));
const poetOf = (v) => (POETS.find(([re]) => re.test(v.title)) || [null, POET_REST])[1];
const rawVideos = (data.videos || []).map((v) => ({ ...v, title: cleanTitle(v.title), poet: poetOf(v) }));
const songVideos = rawVideos.filter((v) => !v.subject);
const poets = [...POETS.map((p) => p[1]), POET_REST]
  .map((name) => ({ name, items: songVideos.filter((v) => v.poet === name) }))
  .filter((p) => p.items.length);
const videos = rawVideos;

const subjects = [...SUBJECTS, FALLBACK]
  .map((s) => {
    const rank = (l) => {
      const i = (s.order || []).indexOf(l.id);
      return i < 0 ? 1e6 : i;
    };
    const items = rawLessons.filter((l) => l.sub === s.slug).sort((a, b) => rank(a) - rank(b));
    return { ...s, items, videos: rawVideos.filter((v) => (v.subject ? v.subject === s.slug : !!s.videos)) };
  })
  .filter((s) => s.items.length || s.videos.length);

/* רצף ההאזנה של כל האתר: נושא אחרי נושא */
const lessons = subjects.flatMap((s) => s.items);
const subjectOf = (l) => subjects.find((s) => s.slug === l.sub) || null;
const frameOf = (l) => frames.find((t) => t.name === l.topic) || null;
/* "שיעורים נוספים" הוא סל שאריות ולא מסגרת של ממש, ולכן לא מוצג כמקום מסירה */
const realFrame = (t) => !!t && t.slug !== 'others';
const frameSlug = (t) => t.slug || slugify(t.name);

const subHref = (s) => `/t/${s.slug}.html`;
const frameHref = (t) => `/t/${frameSlug(t)}.html`;
const lessonHref = (l) => `/l/${l.id}.html`;
const videoHref = (v) => `/v/${v.yt}.html`;

/* ---------------------------------------------------------------- output */

const written = [];
const out = (rel, content) => {
  const p = join(ROOT, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content);
  written.push(rel);
};

out(
  'assets/playlist.js',
  `window.LURIA=${JSON.stringify(
    lessons.map((l) => ({ id: l.id, src: l.audio ? AUDIO_BASE + l.audio : '', title: l.title, sub: subjectOf(l).name, href: lessonHref(l), dur: l.duration || 0 }))
  )};\n`
);

const ver = (rel) => createHash('sha1').update(readFileSync(join(ROOT, rel))).digest('hex').slice(0, 8);
const asset = (rel) => `/${rel}?v=${ver(rel)}`;

/* ---------------------------------------------------------------- icons */

const svg = (d, cls = '') => `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const IC = {
  play: svg('<path d="M7.5 4.6v14.8L19.6 12z"/>', 'ic-play'),
  pause: svg('<path d="M6.5 5h4v14h-4zM13.5 5h4v14h-4z"/>', 'ic-pause'),
  // האתר נקרא מימין לשמאל: הבא נמצא משמאל
  next: svg('<path d="M18 5.2v13.6L8.4 12zM5.4 5.2h2v13.6h-2z"/>'),
  prev: svg('<path d="M6 5.2v13.6l9.6-6.8zM16.6 5.2h2v13.6h-2z"/>'),
  view: svg('<path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 2v14a7 7 0 0 1 0-14z" fill-rule="evenodd"/>'),
  me: svg('<path d="M12 3.5a4.25 4.25 0 1 0 0 8.5 4.25 4.25 0 0 0 0-8.5zm0 2a2.25 2.25 0 1 1 0 4.5 2.25 2.25 0 0 1 0-4.5zM12 13.5c-4.6 0-8 2.6-8 6v1h16v-1c0-3.4-3.4-6-8-6zm0 2c2.9 0 5.100 1.200 5.800 3H6.200c.7-1.800 2.900-3 5.800-3z"/>'),
  search: svg('<path d="M10.5 4a6.5 6.5 0 1 0 4 11.6l4.5 4.5 1.4-1.4-4.5-4.5A6.5 6.5 0 0 0 10.5 4zm0 2a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9z"/>'),
};

const GOOGLE =
  '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.500 0 6.600 1.200 9 3.600l6.700-6.700C35.600 2.600 30.200 0 24 0 14.600 0 6.500 5.400 2.600 13.200l7.800 6.100C12.300 13.200 17.600 9.500 24 9.500z"/><path fill="#4285F4" d="M46.100 24.600c0-1.600-.1-2.800-.4-4.100H24v7.800h12.500c-.3 2.100-1.600 5.200-4.700 7.300l7.600 5.900c4.500-4.200 6.700-10.300 6.700-16.900z"/><path fill="#FBBC05" d="M10.400 28.700c-.5-1.500-.8-3-.8-4.700s.3-3.200.8-4.700l-7.800-6.100C.9 16.500 0 20.100 0 24s.9 7.500 2.600 10.800l7.800-6.100z"/><path fill="#34A853" d="M24 48c6.200 0 11.500-2 15.400-5.600l-7.600-5.900c-2 1.400-4.700 2.400-7.800 2.400-6.400 0-11.700-3.700-13.600-8.900l-7.800 6.100C6.500 42.600 14.600 48 24 48z"/></svg>';

/* רץ לפני הציור הראשון, כדי שמצב כהה לא יהבהב בלבן. ההמשך ב-app.js */
const THEME_JS = `<script>try{var m=localStorage.getItem('luria:theme');if(m==='dark'||m==='auto'&&matchMedia('(prefers-color-scheme:dark)').matches){document.documentElement.dataset.theme='dark';document.querySelector('meta[name=theme-color]').content='#05202a'}}catch(e){}</script>`;

/* ---------------------------------------------------------------- shell */

/* התמונה שרואים כששולחים קישור. לכל דף תמונה משלו ב-assets/og (נוצרות ב-tools/og/make.py),
   ודף שעוד אין לו תמונה מקבל את של הנושא שלו או את הראשית */
const ogFile = (path) => `/assets/og/${path.replace(/^\/|\.html$/g, '').replace(/\//g, '-') || 'home'}.jpg`;
const ogImage = (path, fallback) => {
  const hit = [ogFile(path), fallback && ogFile(fallback), '/assets/og/home.jpg'].filter(Boolean).find((f) => existsSync(join(ROOT, f)));
  return hit ? `${hit}?v=${ver(hit)}` : '/assets/img/og.jpg';
};

function shell({ title, desc, path, body, bodyClass = '', tone = '', extraHead = '', noindex = false, nav = '', og = '' }) {
  const fullTitle = title ? `${title} · ${site.name}` : site.name;
  const d = esc(desc || site.description || '');
  const url = esc(BASE + path);
  const link = (key, href, label) => `<a href="${href}"${nav === key ? ' aria-current="page"' : ''}>${label}</a>`;
  return `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${d}">
<link rel="canonical" href="${url}">
<meta name="robots" content="${noindex ? 'noindex' : 'index'},follow">
<meta name="theme-color" content="#ffffff">
${THEME_JS}
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(site.name)}">
<meta property="og:title" content="${esc(fullTitle)}">
<meta property="og:description" content="${d}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${BASE}${ogImage(path, og)}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(title || site.name)}">
<meta property="og:locale" content="he_IL">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/assets/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/assets/img/icon-180.png">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="preload" href="/fonts/frank-he.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/plex-he-400.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${asset('assets/style.css')}">
${extraHead}</head>
<body class="${bodyClass}"${tone ? ` style="--tone:${tone}"` : ''}>
<a class="skip" href="#page">דילוג לתוכן</a>
<header class="top">
  <div class="wrap top-in">
    <a class="brand" href="/">${RAV.replace('אב״י ', '<i>אב״י </i>')}</a>
    <nav class="nav" aria-label="ניווט ראשי">
      ${link('topics', '/#topics', 'נושאים')}
      ${link('lessons', '/lessons.html', 'שיעורים')}
      ${link('videos', '/videos.html', 'וידאו')}
      <a class="nav-me" href="/progress.html" aria-label="ההתקדמות שלי" title="ההתקדמות שלי"${nav === 'me' ? ' aria-current="page"' : ''}>${IC.me}</a>
      <button class="nav-view" type="button" data-view aria-expanded="false" aria-controls="view" aria-label="תצוגה: מצב כהה ובהירות" title="תצוגה">${IC.view}</button>
    </nav>
  </div>
  <div class="view" id="view" role="dialog" aria-labelledby="view-h" hidden>
    <h2 id="view-h">תצוגה</h2>
    <fieldset>
      <legend class="sr">צבעי האתר</legend>
      <label class="seg"><input type="radio" name="theme" value="light" checked><span>בהיר</span></label>
      <label class="seg"><input type="radio" name="theme" value="dark"><span>כהה</span></label>
      <label class="seg"><input type="radio" name="theme" value="auto"><span>לפי המכשיר</span></label>
    </fieldset>
    <label class="view-b" for="dim"><span>בהירות</span><b data-dim>100%</b></label>
    <input type="range" id="dim" min="40" max="100" step="5" value="100">
    <p>מעמעם את האתר בלבד. הבחירה נשמרת בדפדפן הזה.</p>
  </div>
</header>
<main id="page" tabindex="-1">
${body}
</main>
<footer class="foot">
  <div class="wrap foot-in">
    <p class="foot-name">${esc(site.name)}</p>
    <nav class="foot-nav" aria-label="קישורים נוספים">
      <a href="/progress.html">ההתקדמות שלי</a>
      <a href="/#about">על האתר</a>
      <a href="/legal.html">נגישות, פרטיות ותנאים</a>
    </nav>
  </div>
</footer>
<div class="sr" id="live" aria-live="polite"></div>
<script src="${asset('assets/playlist.js')}" defer></script>
<script src="${asset('assets/app.js')}" defer></script>
<script src="${asset('assets/sync.js')}" defer></script>
<script>(function(){var h=location.hostname;var d=/(^|\\.)avihaydigital\\.com$/.test(h)?'.avihaydigital.com':(h==='aviay138.github.io'?'aviay138.github.io':'');if(/[?&]gc_off=1/.test(location.search)&&d)document.cookie='gc_off=1;path=/;domain='+d+';max-age=315360000;samesite=lax';if(/(^|;\\s*)gc_off=1/.test(document.cookie))return;var s=document.createElement('script');s.async=true;s.src='//gc.zgo.at/count.js';s.setAttribute('data-goatcounter','https://luria.goatcounter.com/count');document.head.appendChild(s)})();</script>
</body>
</html>
`;
}

/* ---------------------------------------------------------------- player */

const seekHTML = (l) => `<div class="seek">
      <div class="coil" aria-hidden="true"></div>
      <input type="range" min="0" max="1000" value="0" step="1" aria-label="מיקום בהקלטה" data-act="seek">
    </div>
    <div class="times"><time data-cur>0:00</time><time data-tot>${clock(l.duration)}</time></div>`;

function clock(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const p = (n) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return h ? `${h}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${Math.floor(s / 60)}:${p(s % 60)}`;
}

const step = (kind, target, href) => {
  const label = kind === 'next' ? 'הבא' : 'הקודם';
  return target
    ? `<a class="step" data-step="${kind}" href="${href}" aria-label="השיעור ${label}: ${esc(target.title)}">${IC[kind]}<span>${label}</span></a>`
    : `<span class="step is-off" aria-hidden="true">${IC[kind]}<span>${label}</span></span>`;
};

function controls(l, prev, next) {
  if (!l.audio) {
    return `<p class="noaudio">ההקלטה של השיעור הזה עוד לא הועלתה.</p>
    <div class="ctl">${step('prev', prev, prev && lessonHref(prev))}<span></span>${step('next', next, next && lessonHref(next))}</div>`;
  }
  return `${seekHTML(l)}
    <div class="ctl">
      ${step('prev', prev, prev && lessonHref(prev))}
      <button class="jump" type="button" data-act="back" aria-label="15 שניות אחורה"><b>15−</b></button>
      <button class="pbtn" type="button" data-act="toggle" aria-label="ניגון">${IC.play}${IC.pause}</button>
      <button class="jump" type="button" data-act="fwd" aria-label="15 שניות קדימה"><b>15+</b></button>
      ${step('next', next, next && lessonHref(next))}
    </div>
    <div class="opts">
      <button type="button" data-act="rate" aria-label="מהירות השמעה 1×"><b data-rate>1×</b></button>
      <button type="button" data-act="auto" aria-pressed="true">מנגן ברצף</button>
      <button type="button" data-act="listened" aria-pressed="false">שמעתי</button>
      <a href="${AUDIO_BASE}${esc(l.audio)}" download>הורדה</a>
    </div>`;
}

const posLabel = (l) => {
  const s = subjectOf(l);
  if (!s) return '';
  return s.items.length > 1 ? `שיעור ${s.items.indexOf(l) + 1} מתוך ${s.items.length}` : '';
};
const metaLine = (l) => [posLabel(l), fmtDur(l.duration), l.date ? fmtDate(l.date) : ''].filter(Boolean);
const metaHTML = (bits) => `<p class="meta">${bits.map((b) => `<span>${esc(b)}</span>`).join('')}</p>`;

/* הדף השכן שמציץ מהצד ונכנס בדפדוף. אותו מבנה כמו הדף עצמו, בלי פקדים פעילים */
const ghost = (l, side) => {
  if (!l) return `<div class="sheet ghost is-none" aria-hidden="true"></div>`;
  const s = subjectOf(l);
  return `<div class="sheet ghost" data-side="${side}" aria-hidden="true" style="--tone:${s.tone}">
    <p class="sheet-sub">${esc(s.name)}</p>
    <p class="h1">${esc(l.title)}</p>
    ${metaHTML(metaLine(l))}
    <div class="sheet-ctl"><div class="seek"><div class="coil"></div></div><div class="times"><span>0:00</span><span>${clock(l.duration)}</span></div>
      <div class="ctl"><span class="step">${IC.prev}<span>הקודם</span></span><span class="jump"><b>15−</b></span><span class="pbtn">${IC.play}</span><span class="jump"><b>15+</b></span><span class="step">${IC.next}<span>הבא</span></span></div>
      <div class="opts"><span>&nbsp;</span></div>
    </div>
  </div>`;
};

/* ---------------------------------------------------------------- summary + sources */

/* חובה מעל כל טקסט שנוצר אוטומטית: סיכום או תמלול. מופיע מעצמו בכל שיעור וסרטון שיש לו סיכום.
   אם נוסף תמלול לאתר: aiNote('התמלול') מעליו */
const aiNote = (what) =>
  `<p class="ai-note" role="note"><b>${what} נוצר על ידי בינה מלאכותית, וייתכנו בו טעויות.</b> כדי לדעת מה הרב אמר בדיוק, יש להאזין לשיעור עצמו.</p>`;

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

const hasSources = (l) => !!((l.sources && l.sources.length) || (l.files && l.files.length));

/* איפה קוראים את השיר המלא: lyrics.json, לפי מזהה היוטיוב. אין שם רשומה? קישור לחיפוש בגוגל */
const LYRICS = JSON.parse(readFileSync(join(ROOT, 'lyrics.json'), 'utf8'));
function fullSong(v, by) {
  const isSong = (v.sources || []).some((s) => !s.free && /מילות השיר/.test(s.ref || ''));
  const e = LYRICS[v.yt] || (isSong ? { q: `${cleanTitle(v.title)} ${by || ''} מילים` } : null);
  if (!v.yt || !e) return '';
  const url = e.url || `https://www.google.com/search?q=${encodeURIComponent(e.q)}`;
  return `<p class="full-song"><a href="${esc(url)}" target="_blank" rel="noopener"><b>${e.url ? 'לקריאת השיר המלא' : 'לחיפוש השיר המלא'}</b> <span>${esc(e.url ? e.site : 'בגוגל')}</span></a></p>`;
}

/* זכויות יוצרים: משיר מוגן מוצגות באתר 2–3 שורות בלבד, גם אם ב-lessons.json יש יותר.
   חל על כל סרטון שהמקור שלו הוא "מילות השיר". שיר חופשי או שיר שיש לו רשות: "free": true ברשומת המקור */
function songQuote(v, s) {
  if (!v.yt || s.free || !/מילות השיר/.test(s.ref || '')) return s;
  const names = [v.poet, (s.ref.split(',')[1] || '').trim()].filter((n) => n && n !== POET_REST);
  const heading = (p) => /מילות השיר|לחן:|מתוך [״"'׳]|^המקום:|you want it darker|:\s*$|\||\/ ?[א-ת]/.test(p) || names.some((n) => p.includes(n));
  const all = (s.p || []).map((p) => p.trim()).filter(Boolean);
  let i = 0;
  while (i < 3 && i < all.length - 2 && heading(all[i])) i++;
  const song = all.slice(i);
  const q = song.slice(0, Math.max(2, Math.min(3, Math.floor(song.length * 0.12)))).map((p) => (p.length > 90 ? p.slice(0, p.lastIndexOf(' ', 90)) : p));
  if (q.length) q[q.length - 1] = q[q.length - 1].replace(/[\s,;:.–-]+$/, '') + '…';
  const by = LYRICS[v.yt]?.by || names[1] || names[0];
  return {
    ...s,
    title: cleanTitle(s.title),
    ref: `שורות הפתיחה${by ? `, ${by}` : ''}. השיר מוגן בזכויות יוצרים ולכן מובא כאן רק ציטוט קצר.`,
    p: q,
    url: '',
    more: fullSong(v, by),
  };
}

function sourcesHTML(l) {
  if (!hasSources(l)) return '';
  const body = (l.sources || [])
    .map((s) => songQuote(l, s))
    .map(
      (s) => `<article class="src">
      <header>
        <h3>${esc(s.title)}</h3>
        ${s.ref ? `<p class="src-ref">${esc(s.ref)}</p>` : ''}
      </header>
      ${s.p && s.p.length ? `<div class="src-text">${s.p.map((p) => `<p>${esc(p)}</p>`).join('')}</div>` : ''}
      ${s.more || ''}
      ${s.url ? `<p class="src-url"><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.urlLabel || s.url)}</a></p>` : ''}
    </article>`
    )
    .join('\n');
  const dl = (l.files || []).length
    ? `<ul class="files">${l.files
        .map((f) => `<li><a href="/${esc(String(f.path).replace(/^\//, ''))}" download>${esc(f.name)}</a></li>`)
        .join('')}</ul>`
    : '';
  return `<section class="sources" id="sources" aria-labelledby="src-h">
    <div class="sources-bar">
      <h2 id="src-h">המקורות</h2>
      <div class="zoom" role="group" aria-label="גודל הטקסט במקורות">
        <button type="button" data-zoom="-1" aria-label="א− הקטנת הטקסט">א−</button>
        <button type="button" data-zoom="1" aria-label="א+ הגדלת הטקסט">א+</button>
      </div>
    </div>
    ${body}
    ${dl}
  </section>`;
}

function readingHTML(l) {
  const sum = l.summary && !l.pending ? summaryHTML(l) : '';
  const note = sum
    ? ''
    : `<p class="soon">${hasSources(l) ? 'הסיכום הכתוב של השיעור הזה בהכנה.' : 'הסיכום הכתוב והמקורות של השיעור הזה בהכנה.'}</p>`;
  return `<div class="read">
    ${sum ? `<section class="summary" aria-labelledby="sum-h"><h2 id="sum-h">מה נאמר בשיעור</h2>${aiNote('הסיכום')}${sum}</section>` : note}
    ${(l.sources || []).some((s) => songQuote(l, s).more) ? '' : fullSong(l)}
    ${sourcesHTML(l)}
  </div>`;
}

/* ---------------------------------------------------------------- lists */

const row = (l, { current = null, frame = false } = {}) => `<li>
    <a class="lrow" href="${lessonHref(l)}" data-lesson-row="${esc(l.id)}" data-search="${esc([l.title, subjectOf(l)?.name, l.topic].filter(Boolean).join(' '))}"${current === l.id ? ' aria-current="true"' : ''}>
      <span class="ltitle">${esc(l.title)}</span>
      <span class="lsub">${[frame && realFrame(frameOf(l)) ? l.topic : '', fmtDur(l.duration), l.audio ? '' : 'ההקלטה תעלה בהמשך'].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join('')}</span>
      <span class="lbar" aria-hidden="true"><i></i></span>
    </a>
  </li>`;
const rows = (list, opt) => `<ol class="lrows">${list.map((l) => row(l, opt)).join('')}</ol>`;

const thumb = (v) => `https://i.ytimg.com/vi/${esc(v.yt)}/hqdefault.jpg`;
const videoCard = (v) => `<li class="vcard" data-lesson-row data-search="${esc(`${v.title} ${v.poet} וידאו שיר`)}">
    <a href="${videoHref(v)}" data-video="${esc(v.yt)}"><span class="vthumb"><img src="${thumb(v)}" alt="" loading="lazy" width="480" height="360">${IC.play}</span>
    <span class="vtitle">${esc(v.title)}</span><span class="vseen">צפיתם</span></a>
  </li>`;
const poetGroups = (lvl = 2) =>
  poets
    .map((p) => `<section class="group" data-group><h${lvl}>${esc(p.name)}</h${lvl}><ul class="vgrid">${p.items.map(videoCard).join('')}</ul></section>`)
    .join('');

/* מזהים לחישוב התקדמות: שיעורים, וסרטונים עם קידומת v: */
const subIds = (s) => esc([...s.items.map((l) => l.id), ...s.videos.map((v) => `v:${v.yt}`)].join(' '));

/* ---------------------------------------------------------------- lesson page */

function lessonPage(l, opts = {}) {
  const idx = lessons.indexOf(l);
  const prev = idx > 0 ? lessons[idx - 1] : null;
  const next = idx >= 0 && idx < lessons.length - 1 ? lessons[idx + 1] : null;
  const s = subjectOf(l);
  const f = frameOf(l);

  const body = `<section class="stage" aria-label="נגן השיעור">
  <div class="track" data-deck>
    ${ghost(prev, 'prev')}
    <article class="sheet" data-player data-id="${esc(l.id)}" data-src="${l.audio ? AUDIO_BASE + esc(l.audio) : ''}" data-dur="${l.duration || 0}">
      ${s ? `<p class="sheet-sub"><a href="${subHref(s)}">${esc(s.name)}</a></p>` : `<p class="sheet-sub">${opts.demo ? 'תצוגת דוגמה' : ''}</p>`}
      <h1 class="h1">${esc(l.title)}</h1>
      ${metaHTML(metaLine(l))}
      <div class="sheet-ctl">${controls(l, prev, next)}</div>
    </article>
    ${ghost(next, 'next')}
  </div>
</section>
<div class="wrap lesson-body">
  ${readingHTML(l)}
  ${
    s
      ? `<aside class="more" aria-labelledby="more-h">
    <h2 id="more-h">עוד ב${esc(s.name)}</h2>
    ${rows(s.items, { current: l.id })}
    ${realFrame(f) ? `<p class="frame">השיעור נמסר במסגרת <a href="${frameHref(f)}">${esc(f.name)}</a></p>` : ''}
  </aside>`
      : ''
  }
</div>`;

  return shell({
    title: l.title,
    desc: `${l.title} – שיעור מוקלט של ${RAV}${s ? `, בנושא ${s.name}` : ''}.`,
    path: `/l/${l.id}.html`,
    og: s ? subHref(s) : '',
    body,
    tone: s ? s.tone : '',
    bodyClass: 'page-lesson',
    noindex: !!opts.demo,
  });
}

/* ---------------------------------------------------------------- video page */

const vghost = (v, side) =>
  v
    ? `<div class="sheet ghost" data-side="${side}" aria-hidden="true"><div class="vbox"><img src="${thumb(v)}" alt="" loading="lazy" width="480" height="360">${IC.play}</div><p class="h1">${esc(v.title)}</p></div>`
    : `<div class="sheet ghost is-none" aria-hidden="true"></div>`;

function videoPage(v) {
  const i = videos.indexOf(v);
  const prev = videos[i - 1] || null;
  const next = videos[i + 1] || null;
  const s = subjects.find((x) => x.videos.length);
  const mates = poets.find((p) => p.name === v.poet).items.filter((x) => x !== v);
  const body = `<section class="stage" aria-label="השיעור בווידאו">
  <div class="track" data-deck>
    ${vghost(prev, 'prev')}
    <article class="sheet sheet-v">
      <div class="vbox" data-yt="${esc(v.yt)}" data-title="${esc(v.title)}">
        <a href="https://www.youtube.com/watch?v=${esc(v.yt)}" aria-label="ניגון הסרטון: ${esc(v.title)}"><img src="${thumb(v)}" alt="" width="480" height="360">${IC.play}</a>
      </div>
      <h1 class="h1">${esc(v.title)}</h1>
      <div class="ctl ctl-v">${step('prev', prev, prev && videoHref(prev))}<span class="vpos"><span>${i + 1} מתוך ${videos.length}</span><span class="opts"><button type="button" data-seen="${esc(v.yt)}" aria-pressed="false">צפיתי</button></span></span>${step('next', next, next && videoHref(next))}</div>
    </article>
    ${vghost(next, 'next')}
  </div>
</section>
<div class="wrap lesson-body">
  ${readingHTML(v)}
  ${
    mates.length
      ? `<aside class="more" aria-labelledby="more-h"><h2 id="more-h">${v.poet === POET_REST ? 'עוד ביאורים לשירים' : `עוד שירים של ${esc(v.poet)}`}</h2><ul class="vgrid vgrid-s">${mates.slice(0, 6).map(videoCard).join('')}</ul>
      <p class="frame"><a href="/videos.html">כל ${videos.length} הסרטונים</a></p></aside>`
      : ''
  }
</div>`;
  return shell({
    title: v.title,
    desc: `${v.title} – ביאור מצולם של ${RAV}.`,
    path: `/v/${v.yt}.html`,
    og: '/t/shira.html',
    body,
    tone: s ? s.tone : '',
    nav: 'videos',
    bodyClass: 'page-lesson page-video',
  });
}

/* ---------------------------------------------------------------- schedule */

/* הדפדפן מסמן את המפגש הבא לפי התאריך של היום, כך שהלוח נכון גם בלי בילד חדש */
function scheduleHTML(t, { home = false } = {}) {
  const sch = t.schedule;
  if (!sch || !sch.meetings || !sch.meetings.length) return '';
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  const nextI = sch.meetings.findIndex((m) => m.date >= today);
  const items = sch.meetings
    .map(
      (m, i) => `<li data-date="${esc(m.date)}" class="${m.date < today ? 'is-past' : i === nextI ? 'is-next' : ''}">
        <p class="m-date"><time datetime="${esc(m.date)}">${esc(fmtDate(m.date, { weekday: 'long', day: 'numeric', month: 'long' }))}</time><span>${esc(m.heb || '')}</span></p>
        <p class="m-title">${esc(m.title || '')}</p>
      </li>`
    )
    .join('');
  return `<section class="sched${home ? ' sched-home' : ''}" data-sched${nextI < 0 ? ' data-over' : ''} aria-labelledby="sched-h">
    <h2 id="sched-h">${home ? 'השיעור הבא' : 'מועדי המפגשים'}</h2>
    ${home ? `<p class="m-series">סדרת ״${esc(t.name)}״</p>` : ''}
    <ol>${items}</ol>
    <p class="m-where">${[sch.when, sch.where].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join('')}</p>
    ${home ? `<p class="m-link"><a href="${frameHref(t)}">כל מועדי הסדרה</a></p>` : ''}
  </section>`;
}

/* ---------------------------------------------------------------- home */

/* הנוסח שהרב אומר בפתיחת השיעור, כפי שנשמע בהקלטות l13, l14 ו-l28 */
const BLESSING =
  '<b>יְהִי רָצוֹן</b> מִלְּפָנֶיךָ ה׳ אֱלֹהֵינוּ וֵאלֹהֵי אֲבוֹתֵינוּ, שֶׁלֹּא יֶאֱרַע דְּבַר תַּקָּלָה עַל יָדֵינוּ, וְלֹא נִכָּשֵׁל בִּדְבַר הֲלָכָה, וְיִשְׂמְחוּ בָנוּ חֲבֵרֵינוּ, שֶׁלֹּא נֹאמַר עַל טָמֵא טָהוֹר וְלֹא עַל טָהוֹר טָמֵא, וְלֹא עַל מֻתָּר אָסוּר וְלֹא עַל אָסוּר מֻתָּר, וְלֹא יִכָּשְׁלוּ חֲבֵרֵינוּ בִּדְבַר הֲלָכָה וְנִשְׂמַח בָּהֶם. שֶׁנֶּאֱמַר: כִּי ה׳ יִתֵּן חָכְמָה, מִפִּיו דַּעַת וּתְבוּנָה. גַּל עֵינַי וְאַבִּיטָה נִפְלָאוֹת מִתּוֹרָתֶךָ.';

const scheduled = frames.find((t) => t.schedule && t.schedule.meetings && t.schedule.meetings.length);
const first = lessons.find((l) => l.audio);

const homeBody = `<section class="hero">
  <div class="wrap hero-in">
    <img class="portrait" src="/assets/img/rav-oval.webp" alt="${RAV}" width="496" height="648" fetchpriority="high">
    <div class="hero-t">
      <h1><span>שיעורי הרב</span> <span>אב״י לוריא</span></h1>
    </div>
    <div class="blessing">
      <h2>ברכת בית המדרש</h2>
      <p>${BLESSING}</p>
    </div>
    ${
      first
        ? `<div class="listen" data-player data-hero data-id="${esc(first.id)}" data-src="${AUDIO_BASE}${esc(first.audio)}" data-dur="${first.duration || 0}">
      <button class="pbtn" type="button" data-act="toggle" aria-label="ניגון">${IC.play}${IC.pause}</button>
      <a class="listen-t" href="${lessonHref(first)}"><small data-hero-k>${esc(subjectOf(first).name)}</small><b data-hero-t>${esc(first.title)}</b></a>
      ${seekHTML(first)}
    </div>`
        : ''
    }
    ${scheduled ? scheduleHTML(scheduled, { home: true }) : ''}
  </div>
</section>

<section class="wrap sec" id="topics" aria-labelledby="topics-h">
  <h2 id="topics-h" class="h2">הנושאים</h2>
  <ul class="cards">${subjects
    .map(
      (s) => `<li><a class="card" href="${subHref(s)}" style="--tone:${s.tone};--n:${s.items.length + s.videos.length}" data-ids="${subIds(s)}">
      <h3>${esc(s.name)}</h3>
      <p>${esc(s.desc)}</p>
      <span class="card-n">${[s.items.length ? nLessons(s.items.length) : '', s.videos.length ? nVideos(s.videos.length) : ''].filter(Boolean).join(' ו־')}</span>
      <span class="winds" aria-hidden="true"><i></i></span>
    </a></li>`
    )
    .join('')}</ul>
</section>

<section class="wrap sec me-home" aria-labelledby="me-h">
  <div>
    <h2 id="me-h">ההתקדמות שלי</h2>
    <p data-sum>האתר זוכר אילו שיעורים שמעתם ואיפה עצרתם.</p>
  </div>
  <a href="/progress.html">מה שמעתי, ואיך שומרים את זה בכל המכשירים</a>
</section>

<section class="wrap sec find" id="lessons" aria-labelledby="find-h">
  <h2 id="find-h" class="h2">מחפשים שיעור מסוים?</h2>
  <form class="search" action="/lessons.html" role="search">
    <input type="search" name="q" placeholder="שם שיעור, נושא או שיר" aria-label="חיפוש שיעור" autocomplete="off">
    <button type="submit">${IC.search}<span>חיפוש</span></button>
  </form>
  <p><a href="/lessons.html">לרשימה המלאה: ${lessons.length} שיעורים מוקלטים ו־${videos.length} סרטונים</a></p>
</section>

${
  videos.length
    ? `<section class="sec songs" id="video" aria-labelledby="video-h">
  <div class="wrap">
    <h2 id="video-h" class="h2">ביאורים לשירים</h2>
    <p class="sec-lead">שיעורים מצולמים, כל אחד סביב שיר אחד.</p>
    <ul class="vstrip">${poets.filter((p) => p.name !== POET_REST).map((p) => videoCard(p.items[0])).join('')}</ul>
    <p><a href="/videos.html">כל ${videos.length} הסרטונים, לפי יוצר</a></p>
  </div>
</section>`
    : ''
}

<section class="wrap sec about" id="about" aria-labelledby="about-h">
  <h2 id="about-h" class="h2">על האתר</h2>
  <img class="about-portrait" src="/assets/img/rav-about.webp" alt="${RAV}" width="620" height="620" loading="lazy">
  <div>
    <p>כאן נאספים שיעוריו של ${RAV}. כל שיעור מובא בהקלטה מלאה, והסיכומים הכתובים והמקורות מתווספים אליו בהדרגה.</p>
    <p>השיעורים מסודרים לפי מה שנלמד בהם. הם נמסרו במסגרות שונות: ${frames
      .filter((t) => realFrame(t) && rawLessons.some((l) => l.topic === t.name))
      .map((t) => `<a href="${frameHref(t)}">${esc(t.name)}</a>`)
      .join(', ')}.</p>
  </div>
</section>`;

out(
  'index.html',
  shell({
    desc: 'הקלטות מלאות ומקורות מנוקדים, מסודרים לפי נושאים. להאזנה באתר.',
    path: '/',
    body: homeBody,
    bodyClass: 'page-home',
    extraHead: `<script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: site.name,
      description: site.description || '',
      url: BASE + '/',
      inLanguage: 'he',
      about: { '@type': 'Person', name: RAV },
    })}</script>\n`,
  })
);

/* ---------------------------------------------------------------- subject + frame pages */

const pageHead = (h, p, extra = '') => `<header class="phead"><div class="wrap"><h1>${esc(h)}</h1>${p ? `<p>${esc(p)}</p>` : ''}${extra}</div></header>`;

const otherSubjects = (cur) => `<nav class="wrap others" aria-labelledby="oth-h"><h2 id="oth-h">נושאים נוספים</h2><ul>${subjects
  .filter((s) => s !== cur)
  .map((s) => `<li><a href="${subHref(s)}" style="--tone:${s.tone}">${esc(s.name)}</a></li>`)
  .join('')}</ul></nav>`;

for (const s of subjects) {
  const body = `${pageHead(s.name, s.desc)}
<div class="wrap tbody">
  ${s.items.length ? rows(s.items, { frame: true }) : ''}
  ${
    s.videos.length
      ? `<h2 class="h2">${s.videos.every((v) => !v.subject) ? 'ביאורים לשירים' : 'שיעורים מצולמים'}</h2>${
          s.videos.every((v) => !v.subject)
            ? poetGroups(3)
            : `<ul class="vgrid vgrid-s">${s.videos.map(videoCard).join('')}</ul>`
        }`
      : ''
  }
</div>
${otherSubjects(s)}`;
  out(`t/${s.slug}.html`, shell({ title: s.name, desc: s.desc, path: `/t/${s.slug}.html`, body, tone: s.tone, nav: 'topics', bodyClass: 'page-topic' }));
}

for (const t of frames) {
  const slug = frameSlug(t);
  if (subjects.some((s) => s.slug === slug)) {
    console.warn(`! המסגרת "${t.name}" והנושא חולקים slug (${slug}) – דף המסגרת לא נבנה`);
    continue;
  }
  const its = lessons.filter((l) => l.topic === t.name);
  const poster = t.poster
    ? `<figure class="poster"><picture><source srcset="/${esc(t.poster.src)}" type="image/webp"><img src="/${esc(t.poster.jpg || t.poster.src)}" alt="${esc(t.poster.alt || '')}" loading="lazy" width="1200" height="671"></picture></figure>`
    : '';
  const sch = scheduleHTML(t);
  const body = `${pageHead(t.name, t.desc)}
<div class="wrap tbody">
  ${sch || poster ? `<div class="series">${sch}${poster}</div>` : ''}
  ${its.length ? `<h2 class="h2">השיעורים שהוקלטו</h2>${rows(its)}` : '<p class="soon">עוד לא הועלו שיעורים מהמסגרת הזאת.</p>'}
</div>
${otherSubjects(null)}`;
  out(`t/${slug}.html`, shell({ title: t.name, desc: t.desc || `${t.name} – ${site.name}`, path: `/t/${slug}.html`, body, bodyClass: 'page-topic' }));
}

/* ---------------------------------------------------------------- lessons, videos */

for (const l of lessons) out(`l/${l.id}.html`, lessonPage(l));
if (demo) out('l/demo.html', lessonPage(demo, { demo: true }));
for (const v of videos) out(`v/${v.yt}.html`, videoPage(v));

out(
  'lessons.html',
  shell({
    title: 'כל השיעורים',
    path: '/lessons.html',
    nav: 'lessons',
    bodyClass: 'page-topic',
    body: `${pageHead(
      'כל השיעורים',
      '',
      `<div class="search"><input type="search" id="q" placeholder="שם שיעור, נושא או שיר" aria-label="חיפוש שיעור" autocomplete="off">${IC.search}</div><p class="sr" id="found" aria-live="polite"></p>`
    )}
<div class="wrap tbody" id="results">
  ${subjects
    .filter((s) => s.items.length)
    .map((s) => `<section class="group" data-group style="--tone:${s.tone}"><h2><a href="${subHref(s)}">${esc(s.name)}</a></h2>${rows(s.items, { frame: true })}</section>`)
    .join('')}
  ${videos.length ? `<section class="group" data-group><h2><a href="/videos.html">ביאורים לשירים, בווידאו</a></h2><ul class="vgrid vgrid-s">${videos.map(videoCard).join('')}</ul></section>` : ''}
  <p class="soon" id="none" hidden>אין שיעור שמתאים לחיפוש. נסו מילה אחת מתוך השם.</p>
</div>`,
  })
);

out(
  'progress.html',
  shell({
    title: 'ההתקדמות שלי',
    desc: 'אילו שיעורים שמעתם, איפה עצרתם, ואיך שומרים את זה בכל המכשירים.',
    path: '/progress.html',
    nav: 'me',
    noindex: true,
    bodyClass: 'page-topic page-me',
    body: `<header class="phead"><div class="wrap"><h1>ההתקדמות שלי</h1>
  <p data-sum>עוד לא סימנתם שיעורים. שיעור ששומעים עד הסוף מסומן לבד, ואפשר גם ללחוץ על ״שמעתי״ בעמוד השיעור.</p>
  <div class="seek" aria-hidden="true"><div class="coil" data-sum-coil></div></div></div></header>
<div class="wrap tbody me">
  <section class="acct" data-account aria-labelledby="acct-h">
    <div data-acc-off>
      <h2 id="acct-h">לשמור את ההתקדמות בחשבון</h2>
      <p>כרגע האתר זוכר מה שמעתם ואיפה עצרתם רק בדפדפן הזה. אם תעברו למכשיר אחר או תנקו את נתוני הדפדפן, זה לא יהיה שם. התחברות עם Google שומרת את זה בחשבון שלכם.</p>
      <ul>
        <li><b>ממשיכים מאותה נקודה.</b> עצרתם באמצע שיעור בטלפון? הוא יחכה לכם באותו מקום במחשב.</li>
        <li><b>יודעים מה כבר שמעתם.</b> השיעורים ששמעתם והסרטונים שצפיתם בהם מסומנים בכל נושא.</li>
        <li><b>לא מתחילים מחדש</b> כשמחליפים טלפון או דפדפן.</li>
      </ul>
      <button class="g-btn" type="button" data-acc-in disabled>${GOOGLE}<span data-acc-label>התחברות עם Google</span></button>
      <p class="acct-s">לא חובה להתחבר, וכל השיעורים פתוחים גם בלי זה. נשמרים רק נתוני ההתקדמות, והשם והתמונה מחשבון Google. <a href="/legal.html#privacy">עוד על פרטיות</a></p>
    </div>
    <div data-acc-on hidden>
      <h2>מחוברים בתור <span data-acc-name></span></h2>
      <p data-acc-time></p>
      <p>בכל מכשיר שתתחברו בו עם אותו חשבון תמצאו את השיעורים ששמעתם, ותמשיכו מאיפה שעצרתם.</p>
      <button class="g-btn" type="button" data-acc-out>התנתקות</button>
      <p class="acct-s">אחרי התנתקות ההתקדמות נשארת גם בדפדפן הזה. <a href="/legal.html#privacy">עוד על פרטיות</a></p>
    </div>
    <p class="acct-note" data-acc-note role="status"></p>
  </section>
  <section class="me-open" aria-labelledby="open-h">
    <h2 id="open-h">להמשיך להאזין</h2>
    <ol class="lrows" data-open></ol>
    <p class="soon" data-open-none>אין שיעור שעצרתם באמצע. <a href="/#topics">לבחירת שיעור לפי נושא</a></p>
  </section>
  <section class="me-subs" aria-labelledby="subs-h">
    <h2 id="subs-h">לפי נושאים</h2>
    <ul>${subjects
      .map(
        (s) => `<li><a href="${subHref(s)}" style="--tone:${s.tone};--n:${s.items.length + s.videos.length}" data-ids="${subIds(s)}"><b>${esc(s.name)}</b><span data-of>0 מתוך ${s.items.length + s.videos.length}</span><span class="winds" aria-hidden="true"><i></i></span></a></li>`
      )
      .join('')}</ul>
  </section>
</div>`,
  })
);

if (videos.length) {
  out(
    'videos.html',
    shell({
      title: 'ביאורים לשירים',
      desc: `שיעוריו המצולמים של ${RAV}: ביאורים לשירים, לצפייה באתר.`,
      path: '/videos.html',
      nav: 'videos',
      bodyClass: 'page-topic',
      body: `${pageHead('ביאורים לשירים', `${songVideos.length} שיעורים מצולמים, כל אחד סביב שיר אחד.`)}<div class="wrap tbody">${poetGroups()}</div>`,
    })
  );
}

out(
  '404.html',
  shell({
    title: 'הדף לא נמצא',
    desc: 'הדף שחיפשתם לא קיים.',
    path: '/404.html',
    noindex: true,
    bodyClass: 'page-topic',
    body: `${pageHead('הדף לא נמצא', 'ייתכן שהקישור השתנה. אפשר למצוא את השיעור ברשימה המלאה.', '<p><a href="/lessons.html">לכל השיעורים</a></p>')}`,
  })
);

/* ---------------------------------------------------------------- sitemap, robots, manifest */

const urls = [
  { loc: '/', pri: '1.0' },
  ...subjects.map((s) => ({ loc: subHref(s), pri: '0.9' })),
  { loc: '/lessons.html', pri: '0.8' },
  ...(videos.length ? [{ loc: '/videos.html', pri: '0.8' }] : []),
  ...lessons.map((l) => ({ loc: lessonHref(l), pri: '0.7', last: l.date })),
  ...frames.map((t) => ({ loc: frameHref(t), pri: '0.5' })),
  ...videos.filter((v) => v.summary).map((v) => ({ loc: videoHref(v), pri: '0.6' })),
];
out(
  'sitemap.xml',
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map((u) => `<url><loc>${esc(BASE + u.loc)}</loc>${u.last ? `<lastmod>${esc(u.last)}</lastmod>` : ''}<priority>${u.pri}</priority></url>`)
  .join('\n')}
</urlset>
`
);

out('robots.txt', `User-agent: *\nAllow: /\nDisallow: /l/demo.html\nSitemap: ${BASE}/sitemap.xml\n`);

out(
  'manifest.webmanifest',
  JSON.stringify(
    {
      name: site.name,
      short_name: 'הרב לוריא',
      description: site.description || '',
      lang: 'he',
      dir: 'rtl',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      background_color: '#ffffff',
      theme_color: '#ffffff',
      icons: [
        { src: '/assets/icon.svg', sizes: 'any', type: 'image/svg+xml' },
        { src: '/assets/img/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
      ],
    },
    null,
    2
  ) + '\n'
);

out(
  'tools/og/list.json',
  JSON.stringify(
    [
      { f: ogFile('/') },
      ...subjects.map((s) => ({ f: ogFile(subHref(s)), t: s.name, k: 'שיעורים לפי נושאים' })),
      ...frames.filter((t) => !subjects.some((s) => s.slug === frameSlug(t))).map((t) => ({ f: ogFile(frameHref(t)), t: t.name, k: 'שיעורים' })),
      ...lessons.map((l) => ({ f: ogFile(lessonHref(l)), t: l.title, k: subjectOf(l).name })),
      ...videos.map((v) => ({ f: ogFile(videoHref(v)), t: v.title, k: 'ביאורים לשירים, בווידאו' })),
    ],
    null,
    1
  ) + '\n'
);

const noFile = AUDIO_BASE ? [] : lessons.filter((l) => l.audio && !existsSync(join(ROOT, l.audio)));
console.log(`built ${written.length} files · ${lessons.length} lessons · ${subjects.length} subjects · ${videos.length} videos`);
for (const s of subjects) console.log(`  ${s.slug}: ${s.items.map((l) => l.id).join(' ')}${s.videos.length ? ` + ${s.videos.length} videos` : ''}`);
if (unsorted.length) console.log('! לא שויכו לנושא (להוסיף ב-subjects.mjs): ' + unsorted.map((l) => `${l.id} ${l.title}`).join(' | '));
if (noFile.length) console.log('! חסר קובץ שמע: ' + noFile.map((l) => l.id).join(' '));
