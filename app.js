/* Kuchařka — Vietnam · Korea · Japonsko
   Offline PWA nad původní HTML kuchařkou. Vanilla JS, bez závislostí. */
(function () {
'use strict';

/* ---------------- helpers ---------------- */
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const DAYS = ['Pondělí','Úterý','Středa','Čtvrtek','Pátek','Sobota','Neděle'];
const DAYS_S = ['PO','ÚT','ST','ČT','PÁ','SO','NE'];

const SEC = {
  vn:{name:'Vietnam', short:'VIETNAM'},
  kr:{name:'Korea', short:'KOREA'},
  jp:{name:'Japonsko', short:'JAPONSKO'},
  su:{name:'Sushi', short:'SUSHI'},
  hw:{name:'Havaj', short:'BONUS · HAVAJ'}
};

const ICO = {
  cam: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l1.4-2h7.2L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.3"/></svg>'
};
let DATA = null, R = [], byId = {}, PHOTOS = {};
let filters = {sec:null, quick:false, easy:false, fav:false, pantry:false, q:''};
let curDetail = null, curCook = null, cookStep = 0, wakeLock = null;

/* ---------------- state ---------------- */
const KEY = 'kucharka.v1';
const DEF = {fav:{}, cooked:{}, cart:[], plan:{}, pantry:{}, serv:{}, ingdone:{}, prefs:{theme:'auto', wake:true}};
let S = load();

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    return Object.assign(JSON.parse(JSON.stringify(DEF)), raw, {prefs: Object.assign({}, DEF.prefs, raw.prefs || {})});
  } catch (e) { return JSON.parse(JSON.stringify(DEF)); }
}
let saveT = null;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    try { localStorage.setItem(KEY, JSON.stringify(S)); }
    catch (e) { toast('Úložiště telefonu je plné'); }
  }, 120);
}

/* ---------------- photos (IndexedDB) ---------------- */
const IDB = {
  db: null,
  open() {
    return new Promise(res => {
      if (this.db) return res(this.db);
      if (this.dead || !window.indexedDB) return res(null);
      let rq;
      try { rq = indexedDB.open('kucharka-fotky', 1); }
      catch (e) { this.dead = true; return res(null); }
      if (!rq) { this.dead = true; return res(null); }
      rq.onupgradeneeded = () => { try { rq.result.createObjectStore('p'); } catch (e) {} };
      rq.onsuccess = () => { this.db = rq.result; res(this.db); };
      rq.onerror = () => { this.dead = true; res(null); };
      rq.onblocked = () => res(null);
      setTimeout(() => res(this.db || null), 2500);
    });
  },
  async all() {
    let db = null;
    try { db = await this.open(); } catch (e) { return {}; }
    if (!db) return {};
    return new Promise(res => {
      const out = {};
      try {
        const tx = db.transaction('p').objectStore('p').openCursor();
        tx.onsuccess = e => { const c = e.target.result; if (c) { out[c.key] = c.value; c.continue(); } else res(out); };
        tx.onerror = () => res(out);
      } catch (e) { res(out); }
    });
  },
  async put(k, v) {
    try { const db = await this.open(); if (db) db.transaction('p', 'readwrite').objectStore('p').put(v, k); }
    catch (e) {}
  },
  async del(k) {
    try { const db = await this.open(); if (db) db.transaction('p', 'readwrite').objectStore('p').delete(k); }
    catch (e) {}
  }
};

/* obrázky: v „jednosouborové" verzi jsou vložené jako data URI */
const imgSrc = p => (window.__IMG__ && window.__IMG__[p]) || p;
const photoOf = r => PHOTOS[r.id] || (r.img ? imgSrc(r.img) : '');

/* ---------------- toast ---------------- */
let toastT = null;
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 2200);
}

/* ---------------- množství & škálování ---------------- */
const FRAC = {'½':.5,'¼':.25,'¾':.75,'⅓':1/3,'⅔':2/3,'⅛':.125};
const SKIP = /^\s*(mm|cm3|min\b|min\.|minut|hod|°|%|st\b|dní|dnů|x\b|×)/i;

function fmtNum(n) {
  if (n >= 100) return String(Math.round(n / 5) * 5);
  if (n >= 20) return String(Math.round(n));
  n = Math.round(n * 100) / 100;
  if (Math.abs(n - Math.round(n)) < 0.02) return String(Math.round(n));
  const whole = Math.floor(n), fr = n - whole;
  const map = [[.125,'⅛'],[.25,'¼'],[1/3,'⅓'],[.5,'½'],[2/3,'⅔'],[.75,'¾']];
  for (const [v, g] of map) if (Math.abs(fr - v) < 0.045) return (whole ? whole : '') + g;
  return String(n).replace('.', ',');
}
function parseNum(t) {
  t = t.trim();
  if (FRAC[t] != null) return FRAC[t];
  if (/^\d+\s*\/\s*\d+$/.test(t)) { const p = t.split('/'); return +p[0] / +p[1]; }
  return parseFloat(t.replace(',', '.'));
}
/* vrací HTML — vstup se escapuje uvnitř */
function scaleIng(text, ratio) {
  const src = esc(text);
  if (!ratio || Math.abs(ratio - 1) < .001) return src;
  const re = /\([^)]*\)|(\d+\s*\/\s*\d+|[½¼¾⅓⅔⅛]|\d+(?:[.,]\d+)?)(\s*[–—-]\s*(\d+(?:[.,]\d+)?))?/g;
  return src.replace(re, (m, a, rng, b, off, whole) => {
    if (m.charAt(0) === '(') return m;
    const after = whole.slice(off + m.length);
    if (SKIP.test(after)) return m;
    const v1 = parseNum(a);
    if (!isFinite(v1)) return m;
    let out = fmtNum(v1 * ratio);
    if (b != null) out += '–' + fmtNum(parseNum(b) * ratio);
    return '<span class="q">' + out + '</span>';
  });
}
const stripTags = h => String(h).replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const scaleText = (t, ratio) => stripTags(scaleIng(t, ratio));
const baseServ = r => { const n = parseInt(r.serv, 10); return isFinite(n) && n > 0 ? n : 0; };
const servOf = r => S.serv[r.id] || baseServ(r);
const ratioOf = r => { const b = baseServ(r); return b ? servOf(r) / b : 1; };

/* ---------------- časovače v postupu ---------------- */
const T_RE = /(\d+(?:[.,]\d+)?)(\s*[–—-]\s*(\d+(?:[.,]\d+)?))?\s*(hodiny|hodin|hodinu|hod\.?|minuty|minut|min\.?|sekund|vteřin)/gi;
function stepHTML(text, i) {
  return esc(text).replace(T_RE, (m, a, rr, b, unit) => {
    const v = parseNum(b || a);
    if (!isFinite(v)) return m;
    const u = unit.toLowerCase();
    const mult = u.indexOf('hod') === 0 ? 3600 : (u.indexOf('sek') === 0 || u.indexOf('vte') === 0) ? 1 : 60;
    const secs = Math.round(v * mult);
    if (secs < 30 || secs > 6 * 3600) return m;
    return '<button class="timer-inline" data-timer="' + secs + '" data-step="' + (i + 1) + '">⏱ ' + m + '</button>';
  });
}

/* ---------------- časovače ---------------- */
let timers = [], tick = null, actx = null;
function addTimer(secs, label) {
  timers.push({id: Date.now() + Math.random(), left: secs, total: secs, label: label, done: false});
  renderTimers();
  if (!tick) tick = setInterval(() => {
    let ch = false;
    timers.forEach(t => {
      if (t.done) return;
      t.left--; ch = true;
      if (t.left <= 0) { t.left = 0; t.done = true; ring(); }
    });
    if (ch) renderTimers();
  }, 1000);
  toast('Časovač spuštěn: ' + mmss(secs));
}
const mmss = s => (s >= 3600 ? Math.floor(s / 3600) + ':' + String(Math.floor(s % 3600 / 60)).padStart(2, '0') : Math.floor(s / 60)) + ':' + String(s % 60).padStart(2, '0');
function renderTimers() {
  const box = $('#timers');
  box.innerHTML = timers.map(t =>
    '<div class="timer' + (t.done ? ' done' : '') + '"><span class="t">' + (t.done ? '00:00' : mmss(t.left)) +
    '</span><span class="lb">' + esc(t.done ? 'Hotovo — ' + t.label : t.label) + '</span>' +
    '<button data-tstop="' + t.id + '" aria-label="Zrušit časovač">✕</button></div>').join('');
  if (!timers.length && tick) { clearInterval(tick); tick = null; }
}
function ring() {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    [0, .35, .7].forEach(d => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(actx.destination);
      g.gain.setValueAtTime(.0001, actx.currentTime + d);
      g.gain.exponentialRampToValueAtTime(.3, actx.currentTime + d + .02);
      g.gain.exponentialRampToValueAtTime(.0001, actx.currentTime + d + .25);
      o.start(actx.currentTime + d); o.stop(actx.currentTime + d + .3);
    });
  } catch (e) {}
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-tstop]');
  if (b) { timers = timers.filter(t => String(t.id) !== b.dataset.tstop); renderTimers(); }
  const t = e.target.closest('[data-timer]');
  if (t) addTimer(+t.dataset.timer, (curCook ? byId[curCook].name : (curDetail ? byId[curDetail].name : 'Krok')) + ' · krok ' + t.dataset.step);
});

/* ---------------- spíž ---------------- */
let PANTRY = [];
/* ruční slovník: klíč spíže -> vzory, kterými poznáme surovinu v receptu */
const PMATCH = {
  'gochujang': 'gochujang',
  'sezamovy olej': 'sezamov\\w* olej',
  'ryzove nudle': 'ryzov\\w* nudl|vermicelli|nudle \\(pho',
  'sklenene nudle z mungo fazoli': 'sklenen\\w* nudl',
  'ustricna omacka a hoisin omacka': 'ustricn\\w* om|hoisin',
  'ryzovy ocet a panko strouhanka': 'ryzov\\w* oct|ryzov\\w* ocet|panko',
  'miso pasta': 'miso',
  'susene wakame': 'wakame',
  'kimchi': 'kimchi',
  'japonske kari kostky': 'kari kostk',
  'instantni dashi': 'dashi',
  'udon a soba nudle; wasabi a nakladany zazvor': 'udon|soba|wasabi',
  'sojova omacka': 'sojov\\w* om',
  'rybi omacka': 'ryb\\w* om',
  'nori': 'nori',
  'ryzovy papir': 'ryzov\\w* papir',
  'bambusove vyhonky': 'bambus',
  'fazolove klicky': 'klick',
  'bile vino': 'bile vino|mirin|sake',
  'bramborovy nebo kukuricny skrob': 'skrob',
  'sezamova seminka': 'sezam'
};
function pantryKey(item) { return norm(item.split('—')[0].split('(')[0].trim()); }
function pantryHas(item) { return !!S.pantry[pantryKey(item)]; }
function pantryRe(item) {
  const k = pantryKey(item);
  const src = PMATCH[k] || k.split(/[^a-z0-9]+/).filter(w => w.length > 3).map(w => w.slice(0, 5)).join('.*');
  try { return new RegExp(src, 'i'); } catch (e) { return null; }
}
/* suroviny ze spíže, které recept potřebuje */
function exoticFor(r) {
  const hay = norm(r.ing.join(' | '));
  return PANTRY.filter(p => { const re = pantryRe(p); return re && re.test(hay); });
}
function missingFor(r) { return exoticFor(r).filter(p => !pantryHas(p)); }
/* má uživatel tuhle konkrétní surovinu doma? */
function ownedLine(text) {
  const t = norm(text);
  return PANTRY.some(p => { const re = pantryRe(p); return pantryHas(p) && re && re.test(t); });
}

/* ---------------- filtrování ---------------- */
function minutesOf(r) { const m = /(\d+)\s*(min|hod)/i.exec(r.time); if (!m) return 999; return +m[1] * (/hod/i.test(m[2]) ? 60 : 1); }
function list() {
  const q = norm(filters.q).trim();
  return R.filter(r => {
    if (filters.sec && r.sec !== filters.sec) return false;
    if (filters.quick && minutesOf(r) > 30) return false;
    if (filters.easy && norm(r.diff) !== 'snadne') return false;
    if (filters.fav && !S.fav[r.id]) return false;
    if (filters.pantry && missingFor(r).length) return false;
    if (q) {
      const hay = norm([r.name, r.sub, r.desc, r.ing.join(' '), SEC[r.sec].name].join(' '));
      if (!q.split(/\s+/).every(w => hay.indexOf(w) >= 0)) return false;
    }
    return true;
  });
}

/* ---------------- render: domů ---------------- */
function renderChips() {
  const c = [
    {k:'fav', l:'♥ Oblíbené'},
    {k:'quick', l:'Do 30 minut'},
    {k:'easy', l:'Snadné'},
    {k:'pantry', l:'Mám suroviny'}
  ];
  $('#chips').innerHTML =
    Object.keys(SEC).map(k => '<button class="chip" data-sec="' + k + '" style="--c:var(--' + k + ')">' +
      esc(SEC[k].name) + '</button>').join('') +
    c.map(x => '<button class="chip" data-f="' + x.k + '">' + x.l + '</button>').join('');
  $$('#chips .chip').forEach(b => {
    if (b.dataset.sec) b.classList.toggle('on', filters.sec === b.dataset.sec);
    if (b.dataset.f) b.classList.toggle('on', !!filters[b.dataset.f]);
  });
}
function cardHTML(r) {
  const c = S.cooked[r.id], ph = photoOf(r);
  const style = ' style="--accent:var(--' + r.sec + ');--accent-light:var(--' + r.sec + '-light)"';
  const meta = '<div class="meta"><b>' + esc(r.time) + '</b><span>·</span><span>' + esc(r.diff) + '</span>' +
    (c && c.n ? '<span class="badge">uvařeno ' + c.n + '×</span>' : '') + '</div>';
  const fav = '<span class="fav' + (S.fav[r.id] ? ' on' : '') + '" data-fav="' + r.id + '">' + (S.fav[r.id] ? '♥' : '♡') + '</span>';
  if (!ph) {
    return '<button class="card compact" data-open="' + r.id + '"' + style + '><div class="body">' + fav +
      '<span class="land">' + esc(SEC[r.sec].name) + '</span>' +
      '<h3>' + esc(r.name) + '</h3><p class="sub">' + esc(r.sub) + '</p>' + meta + '</div></button>';
  }
  return '<button class="card" data-open="' + r.id + '"' + style + '>' +
    '<div class="ph"><img loading="lazy" decoding="async" src="' + esc(ph) + '" alt="">' +
      '<span class="flagdot">' + esc(SEC[r.sec].name) + '</span>' + fav +
    '</div><div class="body"><h3>' + esc(r.name) + '</h3><p class="sub">' + esc(r.sub) + '</p>' + meta + '</div></button>';
}
function bannerHTML() {
  if (filters.q) return '';
  if (filters.sec) {
    const s = (DATA.sections || []).find(x => x.key === filters.sec);
    if (!s || !s.hero) return '';
    return '<div class="banner" style="--accent:var(--' + s.key + ')"><img src="' + esc(imgSrc(s.hero)) + '" alt="">' +
      '<div class="cap"><h2>' + esc(s.title) + '</h2><p>' + esc(s.sub) + '</p></div></div>';
  }
  if (!DATA.cover) return '';
  return '<div class="banner"><img src="' + esc(imgSrc(DATA.cover)) + '" alt="">' +
    '<div class="cap"><h2>Vietnam · Korea · Japonsko</h2><p>' + R.length + ' receptů, sushi a jeden havajský bonus</p></div></div>';
}
function renderHome() {
  const l = list();
  $('#cards').innerHTML = bannerHTML() + (l.length ? l.map(cardHTML).join('')
    : '<div class="empty"><b>Nic se netrefilo</b>Zkus jiné slovo nebo vypni filtry.</div>');
  $('#count').textContent = l.length + (l.length === 1 ? ' recept' : (l.length < 5 ? ' recepty' : ' receptů'));
  renderChips();
}

/* ---------------- render: detail ---------------- */
function ingList(r) {
  const ratio = ratioOf(r), done = S.ingdone[r.id] || {};
  return '<ul class="ings">' + r.ing.map((t, i) => {
    const head = /^[A-ZÁ-Ž][^:]{2,28}:$/.test(t.trim());
    if (head) return '<li class="head">' + esc(t) + '</li>';
    return '<li class="' + (done[i] ? 'done' : '') + '" data-ing="' + i + '"><span class="box">✓</span>' +
      '<span class="t">' + scaleIng(t, ratio) + '</span></li>';
  }).join('') + '</ul>';
}
function detailHTML(r) {
  const b = baseServ(r), miss = missingFor(r), c = S.cooked[r.id] || {};
  return '<div class="d-hero' + (photoOf(r) ? '' : ' noph') + '">' +
      (photoOf(r) ? '<img src="' + esc(photoOf(r)) + '" alt="">' : '') +
      '<button class="d-back" data-back aria-label="Zpět">‹</button>' +
      '<div class="d-tools">' +
        '<button data-photo="' + r.id + '" aria-label="Vlastní fotka">' + ICO.cam + '</button>' +
        '<button data-fav="' + r.id + '" class="' + (S.fav[r.id] ? 'on' : '') + '" aria-label="Oblíbené">' + (S.fav[r.id] ? '♥' : '♡') + '</button>' +
      '</div>' +
      '<div class="d-titles"><span class="eyebrow">' + esc(SEC[r.sec].short) + '</span>' +
      '<h2>' + esc(r.name) + '</h2><p>' + esc(r.sub) + '</p></div>' +
    '</div>' +
    '<div class="d-meta"><div><b>ČAS</b><span>' + esc(r.time) + '</span></div>' +
      '<div><b>OBTÍŽNOST</b><span>' + esc(r.diff) + '</span></div>' +
      '<div><b>PORCE</b><span>' + esc(r.serv) + '</span></div></div>' +
    '<div class="d-body">' +
      '<p class="d-desc">' + esc(r.desc) + '</p>' +
      (miss.length ? '<div class="tip"><b>CHYBÍ VE SPÍŽI</b>' + miss.map(m => esc(m.split('—')[0].trim())).join(' · ') + '</div>' : '') +
      '<div class="sec-h"><h4>INGREDIENCE</h4><div class="rule"></div><span class="mini" data-addcart="' + r.id + '">+ na nákup</span></div>' +
      (b ? '<div class="serv"><span class="lbl">Počet porcí<br><span class="base">recept je psaný na ' + b + '</span></span>' +
        '<button data-serv="-1" ' + (servOf(r) <= 1 ? 'disabled' : '') + '>–</button>' +
        '<button class="n" data-servset="1">' + servOf(r) + '</button>' +
        '<button data-serv="1" ' + (servOf(r) >= 50 ? 'disabled' : '') + '>+</button></div>' : '') +
      '<div id="ingbox">' + ingList(r) + '</div>' +
      '<div class="sec-h"><h4>POSTUP</h4><div class="rule"></div><span class="mini">' + r.steps.length + ' kroků</span></div>' +
      '<ol class="steps">' + r.steps.map((s, i) => '<li><div class="stxt">' + stepHTML(s, i) + '</div></li>').join('') + '</ol>' +
      (r.tip ? '<div class="tip"><b>TIP</b>' + esc(r.tip) + '</div>' : '') +
      '<div class="sec-h"><h4>MOJE POZNÁMKY</h4><div class="rule"></div></div>' +
      '<div class="stars">' + [1,2,3,4,5].map(n => '<button data-rate="' + n + '" class="' + ((c.rate || 0) >= n ? 'on' : '') + '">' + ((c.rate || 0) >= n ? '★' : '☆') + '</button>').join('') + '</div>' +
      '<div class="cooked"><span>' + (c.n ? 'Uvařeno ' + c.n + '× · naposled ' + esc(c.last) : 'Zatím neuvařeno') + '</span>' +
        '<button class="tool" data-cooked="' + r.id + '">Uvařeno dnes</button></div>' +
      '<textarea class="note-in" id="note" placeholder="Co příště jinak…">' + esc(c.note || '') + '</textarea>' +
    '</div>' +
    '<div class="d-actions">' +
      '<button class="btn ghost" data-plan="' + r.id + '">Do plánu</button>' +
      '<button class="btn" data-cook="' + r.id + '">Vařit krok za krokem</button>' +
    '</div>';
}
/* překryvy zapisujeme do historie, aby fungovalo systémové „zpět" */
let pushed = 0;
function pushOverlay() { pushed++; try { history.pushState({ov: pushed}, ''); } catch (e) {} }
function popOverlay() { if (pushed > 0) { history.back(); return true; } return false; }
window.addEventListener('popstate', () => {
  if (pushed > 0) pushed--;
  if (curCook) closeCook(true);
  else if (curDetail) closeDetail(true);
  else closeSheet();
});

function openDetail(id, keep) {
  const r = byId[id]; if (!r) return;
  if (!curDetail && !keep) pushOverlay();
  curDetail = id;
  const d = $('#detail');
  d.style.setProperty('--accent', 'var(--' + r.sec + ')');
  d.style.setProperty('--accent-light', 'var(--' + r.sec + '-light)');
  d.innerHTML = detailHTML(r);
  d.scrollTop = 0;
  d.classList.add('on'); d.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}
function closeDetail(fromPop) {
  if (!fromPop && popOverlay()) return;
  curDetail = null;
  $('#detail').classList.remove('on');
  $('#detail').setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
  renderHome();
}
function refreshIngs() { const r = byId[curDetail]; if (r) $('#ingbox').innerHTML = ingList(r); }

/* ---------------- vaření ---------------- */
function renderCook() {
  const r = byId[curCook]; if (!r) return;
  const n = r.steps.length;
  $('#cook').innerHTML =
    '<div class="cook-top"><button class="iconbtn" data-cookclose aria-label="Konec vaření">✕</button>' +
      '<span class="nm">' + esc(r.name) + '</span>' +
      '<button class="iconbtn" data-cookings aria-label="Suroviny">☰</button></div>' +
    '<div class="cook-bars">' + r.steps.map((s, i) => '<i class="' + (i <= cookStep ? 'on' : '') + '"></i>').join('') + '</div>' +
    '<div class="cook-body"><div class="n">KROK ' + (cookStep + 1) + ' / ' + n + '</div>' +
      '<div class="txt">' + stepHTML(r.steps[cookStep], cookStep) + '</div></div>' +
    '<div class="cook-nav">' +
      (cookStep > 0 ? '<button class="btn ghost" data-cookgo="-1">‹ Zpět</button>' : '') +
      (cookStep < n - 1 ? '<button class="btn" data-cookgo="1">Další krok ›</button>'
        : '<button class="btn" data-cookdone="' + r.id + '">Hotovo — uvařeno ✓</button>') +
    '</div>';
  $('#cook').style.setProperty('--accent', 'var(--' + r.sec + ')');
  $('#cook').style.setProperty('--accent-light', 'var(--' + r.sec + '-light)');
}
async function openCook(id) {
  if (!curCook) pushOverlay();
  curCook = id; cookStep = 0;
  $('#cook').classList.add('on'); $('#cook').setAttribute('aria-hidden', 'false');
  renderCook();
  if (S.prefs.wake && 'wakeLock' in navigator) {
    try { wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
  }
}
function closeCook(fromPop) {
  if (!fromPop && popOverlay()) return;
  curCook = null;
  $('#cook').classList.remove('on'); $('#cook').setAttribute('aria-hidden', 'true');
  if (wakeLock) { try { wakeLock.release(); } catch (e) {} wakeLock = null; }
}
/* přejetí prstem mezi kroky */
(function () {
  let x0 = null, y0 = null;
  const el = $('#cook');
  el.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, {passive: true});
  el.addEventListener('touchend', e => {
    if (x0 == null || !curCook) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) < 55 || Math.abs(dy) > Math.abs(dx)) return;
    const r = byId[curCook];
    cookStep = Math.max(0, Math.min(r.steps.length - 1, cookStep + (dx < 0 ? 1 : -1)));
    renderCook();
  }, {passive: true});
})();

document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible' && curCook && S.prefs.wake && 'wakeLock' in navigator && !wakeLock) {
    try { wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
  }
});

/* ---------------- nákupní seznam ---------------- */
function cartAdd(items, src) {
  items.forEach(t => {
    const k = norm(t);
    const ex = S.cart.find(c => norm(c.t) === k);
    if (ex) { if (src && ex.src.indexOf(src) < 0) ex.src.push(src); ex.done = false; }
    else S.cart.push({t: t, src: src ? [src] : [], done: false});
  });
  save(); renderCart(); navDot();
}
function renderCart() {
  const open = S.cart.filter(c => !c.done), done = S.cart.filter(c => c.done);
  const row = c => '<div class="row' + (c.done ? ' done' : '') + '" data-cart="' + esc(c.t) + '"><span class="box">✓</span>' +
    '<span class="t">' + esc(c.t) + (c.src && c.src.length ? '<span class="src">' + esc(c.src.join(' · ')) + '</span>' : '') + '</span>' +
    '<button class="del" data-cartdel="' + esc(c.t) + '" aria-label="Smazat">✕</button></div>';
  $('#cart-list').innerHTML =
    '<div class="panel"><h3>K nákupu<span class="n">' + open.length + ' položek</span></h3>' +
      (open.length ? open.map(row).join('') : '<div class="row" style="color:var(--gray)">Zatím prázdno — otevři recept a klepni na „+ na nákup".</div>') +
      '<div class="addrow"><input id="cart-new" placeholder="Přidat položku…" enterkeyhint="done"><button id="cart-add">Přidat</button></div></div>' +
    (done.length ? '<div class="panel"><h3>V košíku<span class="n">' + done.length + '</span></h3>' + done.map(row).join('') + '</div>' : '');
}
function cartText() {
  return 'Nákup — Kuchařka\n' + S.cart.filter(c => !c.done).map(c => '• ' + c.t).join('\n');
}
function navDot() {
  const n = S.cart.filter(c => !c.done).length, d = $('#cart-dot');
  d.hidden = !n; d.textContent = n > 99 ? '99' : n;
}

/* ---------------- plán ---------------- */
function renderPlan() {
  $('#plan-list').innerHTML = DAYS.map((d, i) => {
    const id = S.plan[i], r = id && byId[id];
    return '<button class="day" data-day="' + i + '"><span class="dn">' + DAYS_S[i] + '</span>' +
      '<span class="dish' + (r ? '' : ' none') + '">' + (r ? esc(r.name) : 'Přidat recept') + '</span>' +
      (r ? '<span class="del" data-dayclr="' + i + '">✕</span>' : '<span class="del">+</span>') + '</button>';
  }).join('');
}

/* ---------------- spíž ---------------- */
function renderPantry() {
  $('#pantry-lede').textContent = DATA.pantry.lede;
  const row = (t, k) => '<div class="row' + (S.pantry[pantryKey(t)] ? ' done' : '') + '" data-pantry="' + esc(pantryKey(t)) + '">' +
    '<span class="box">✓</span><span class="t">' + esc(t) + '</span></div>';
  const have = DATA.pantry.have, buy = DATA.pantry.buy;
  const n = buy.filter(pantryHas).length;
  $('#pantry-list').innerHTML =
    '<div class="panel"><h3>Asijský regál<span class="n">' + n + '/' + buy.length + ' doma</span></h3>' + buy.map(row).join('') + '</div>' +
    '<div class="panel"><h3>Základ, který mívám doma</h3>' + have.map(row).join('') + '</div>';
}

/* ---------------- nápověda ---------------- */
const GUIDE = [
  ['⌕', 'Hledání', 'Píšeš do lupy nahoře. Hledá v názvech, popisech i v surovinách — a je jedno, jestli napíšeš „gochujang", „kimchi" nebo „krevety". Diakritiku řešit nemusíš.'],
  ['◔', 'Filtry', 'Štítky pod hlavičkou: země, do 30 minut, snadné, oblíbené a „mám suroviny" (podle toho, co máš odškrtnuté ve Spíži). Dají se kombinovat, druhým klepnutím se vypnou.'],
  ['⤳', 'Vyber za mě', 'Když nevíš, co vařit. Vytáhne náhodný recept z toho, co máš právě vyfiltrované.'],
  ['×', 'Přepočet porcí', 'V každém receptu si nastavíš počet porcí — plus/minus, nebo klepni přímo na číslo a napiš ho. Všechna množství se okamžitě přepočítají, i zlomky (1¼ kg, ½ lžičky). Nastavení si recept pamatuje a přenese se i do nákupního seznamu.'],
  ['✓', 'Odškrtávání surovin', 'Klepnutím na surovinu ji odškrtneš — hodí se při chystání ingrediencí. Zůstane odškrtnutá i po zavření aplikace.'],
  ['▷', 'Vaření krok za krokem', 'Tlačítko dole v receptu. Jeden krok přes celou obrazovku velkým písmem, přejíždíš prstem doleva a doprava. Displej během vaření nezhasne. Na konci se recept zapíše do deníku.'],
  ['⏱', 'Časovače z postupu', 'Každý čas v postupu („10–15 min", „2,5–3 hodiny") je tlačítko. Klepnutím spustíš odpočet, běží dál i když listuješ jinde, a na konci pípne a zavibruje. Časovačů může běžet víc najednou.'],
  ['🛒', 'Nákupní seznam', 'V receptu „+ na nákup" — vybereš, co dokoupit (co máš ve spíži, se předem odškrtne). Množství jdou do seznamu už přepočítaná podle porcí. Seznam se dá poslat do Zpráv nebo zkopírovat.'],
  ['▦', 'Plán týdne', 'Přiřaď recepty ke dnům. Jedním klepnutím pak hodíš suroviny celého týdne do nákupu.'],
  ['⌂', 'Spíž', 'Odškrtni, co máš doma. Podle toho pak recept ukáže „chybí ve spíži" a funguje filtr „mám suroviny". Základní suroviny jsou zaškrtnuté rovnou.'],
  ['♥', 'Oblíbené a deník', 'Srdíčko na fotce. U receptu navíc hvězdičky, poznámka („příště míň chilli") a počítadlo, kolikrát a kdy jsi ho vařil.'],
  ['◎', 'Vlastní fotky', 'Ikona fotoaparátu v receptu — nahradíš ilustrační fotku svojí. Uloží se v telefonu.'],
  ['↓', 'Offline', 'V Nastavení stáhneš fotky do telefonu a kuchařka pak funguje bez signálu — na chatě i v obchodě.'],
  ['☾', 'Vzhled a zálohy', 'Světlý/tmavý režim podle systému nebo natvrdo. Všechna tvoje data (oblíbené, poznámky, fotky, nákup) si můžeš zálohovat do jednoho JSON souboru a obnovit na jiném telefonu.'],
  ['⌾', 'Soukromí', 'Nic se nikam neodesílá. Všechno zůstává jen v tomhle telefonu.']
];
function infoSheet() {
  sheet('Co aplikace umí', GUIDE.map(g =>
    '<div class="item guide"><span><b>' + esc(g[1]) + '</b>' +
    '<span class="sub">' + esc(g[2]) + '</span></span></div>').join('') +
    '<div style="padding:14px 20px 0"><button class="btn" data-close>Jasně</button></div>');
}

/* ---------------- sheet ---------------- */
function sheet(title, html) {
  $('#sheet-box').innerHTML = '<div class="grab"></div><h3>' + esc(title) + '</h3>' + html;
  $('#sheet').classList.add('on');
}
function closeSheet() { $('#sheet').classList.remove('on'); }

/* ---------------- navigace ---------------- */
function go(tab) {
  $$('.screen').forEach(s => s.classList.toggle('on', s.id === 's-' + tab));
  $$('#nav button').forEach(b => b.classList.toggle('on', b.dataset.go === tab));
  window.scrollTo(0, 0);
  if (tab === 'cart') renderCart();
  if (tab === 'plan') renderPlan();
  if (tab === 'pantry') renderPantry();
  if (tab === 'set') renderStats();
}

/* ---------------- nastavení ---------------- */
function applyTheme() {
  const t = S.prefs.theme;
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('#theme-v').textContent = t === 'auto' ? 'Podle systému' : t === 'dark' ? 'Tmavý' : 'Světlý';
  $('#wake-v').textContent = S.prefs.wake ? 'Zapnuto' : 'Vypnuto';
}
function renderStats() {
  const ids = Object.keys(S.cooked).filter(k => S.cooked[k].n);
  const total = ids.reduce((a, k) => a + S.cooked[k].n, 0);
  $('#stats').innerHTML =
    '<div><span class="big">' + total + '</span><span class="lb">UVAŘENO</span></div>' +
    '<div><span class="big">' + ids.length + '</span><span class="lb">RECEPTŮ</span></div>' +
    '<div><span class="big">' + Object.keys(S.fav).filter(k => S.fav[k]).length + '</span><span class="lb">OBLÍBENÝCH</span></div>';
}
async function exportData() {
  const photos = await IDB.all();
  const blob = new Blob([JSON.stringify({v: 1, state: S, photos: photos}, null, 0)], {type: 'application/json'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'kucharka-zaloha-' + new Date().toISOString().slice(0, 10) + '.json';
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Záloha stažena');
}

/* ---------------- fotky ---------------- */
async function savePhoto(id, url) {
  PHOTOS[id] = url;
  await IDB.put(id, url);
  if (IDB.dead) { /* bez IndexedDB fotka vydrží jen do zavření */ }
}
function pickPhoto(id) {
  const inp = $('#photo-in');
  inp.value = '';
  inp.onchange = () => {
    const f = inp.files[0]; if (!f) return;
    const fr = new FileReader();
    fr.onload = () => {
      const im = new Image();
      im.onload = () => {
        const max = 1400, sc = Math.min(1, max / im.width);
        const cv = document.createElement('canvas');
        cv.width = Math.round(im.width * sc); cv.height = Math.round(im.height * sc);
        cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
        const url = cv.toDataURL('image/jpeg', .82);
        savePhoto(id, url);
        if (curDetail === id) openDetail(id);
        toast('Fotka uložena');
      };
      im.src = fr.result;
    };
    fr.readAsDataURL(f);
  };
  inp.click();
}

/* ---------------- události ---------------- */
document.addEventListener('click', e => {
  const t = e.target;
  const hit = sel => t.closest(sel);

  /* karta / detail */
  const fav = hit('[data-fav]');
  if (fav) {
    e.stopPropagation(); e.preventDefault();
    const id = fav.dataset.fav;
    S.fav[id] = !S.fav[id]; if (!S.fav[id]) delete S.fav[id];
    save();
    if (curDetail === id) openDetail(id); else renderHome();
    return;
  }
  const open = hit('[data-open]');
  if (open) { openDetail(open.dataset.open); return; }
  if (hit('[data-back]')) { closeDetail(); return; }

  const serv = hit('[data-serv]');
  if (serv) {
    const r = byId[curDetail];
    S.serv[r.id] = Math.max(1, Math.min(50, servOf(r) + (+serv.dataset.serv)));
    save(); openDetail(r.id); return;
  }
  if (hit('[data-servset]') && curDetail) {
    const r = byId[curDetail];
    const v = prompt('Kolik porcí chceš vařit?', String(servOf(r)));
    if (v !== null) {
      const n = Math.max(1, Math.min(50, parseInt(String(v).replace(',', '.'), 10) || 0));
      if (n) { S.serv[r.id] = n; save(); openDetail(r.id); }
    }
    return;
  }
  const ing = hit('[data-ing]');
  if (ing && curDetail) {
    const i = ing.dataset.ing, m = S.ingdone[curDetail] = S.ingdone[curDetail] || {};
    m[i] = !m[i]; if (!m[i]) delete m[i];
    save(); ing.classList.toggle('done'); return;
  }
  const addc = hit('[data-addcart]');
  if (addc) { addCartSheet(addc.dataset.addcart); return; }
  const rate = hit('[data-rate]');
  if (rate && curDetail) {
    const c = S.cooked[curDetail] = S.cooked[curDetail] || {n: 0};
    c.rate = c.rate === +rate.dataset.rate ? 0 : +rate.dataset.rate;
    save(); openDetail(curDetail); return;
  }
  const ck = hit('[data-cooked]');
  if (ck) {
    const c = S.cooked[ck.dataset.cooked] = S.cooked[ck.dataset.cooked] || {n: 0};
    c.n = (c.n || 0) + 1; c.last = new Date().toLocaleDateString('cs-CZ');
    save(); openDetail(ck.dataset.cooked); toast('Zapsáno do deníku'); return;
  }
  const ph = hit('[data-photo]');
  if (ph) { pickPhoto(ph.dataset.photo); return; }
  const pl = hit('[data-plan]');
  if (pl) { planSheet(pl.dataset.plan); return; }
  const co = hit('[data-cook]');
  if (co) { openCook(co.dataset.cook); return; }

  /* vaření */
  if (hit('[data-cookclose]')) { closeCook(); return; }
  const cg = hit('[data-cookgo]');
  if (cg) {
    const r = byId[curCook];
    cookStep = Math.max(0, Math.min(r.steps.length - 1, cookStep + (+cg.dataset.cookgo)));
    renderCook(); return;
  }
  if (hit('[data-cookings]')) {
    const r = byId[curCook];
    sheet('Suroviny — ' + r.name, '<div style="padding:0 20px 8px">' + ingList(r) + '</div>');
    return;
  }
  const cd = hit('[data-cookdone]');
  if (cd) {
    const c = S.cooked[cd.dataset.cookdone] = S.cooked[cd.dataset.cookdone] || {n: 0};
    c.n = (c.n || 0) + 1; c.last = new Date().toLocaleDateString('cs-CZ');
    save(); closeCook();
    if (curDetail) openDetail(curDetail);
    toast('Dobrou chuť! Zapsáno do deníku'); return;
  }

  /* nákup */
  const cr = hit('[data-cart]');
  if (cr && !hit('[data-cartdel]')) {
    const k = cr.dataset.cart, it = S.cart.find(c => c.t === k);
    if (it) { it.done = !it.done; save(); renderCart(); navDot(); }
    return;
  }
  const cdl = hit('[data-cartdel]');
  if (cdl) { S.cart = S.cart.filter(c => c.t !== cdl.dataset.cartdel); save(); renderCart(); navDot(); return; }

  /* plán */
  const dclr = hit('[data-dayclr]');
  if (dclr) { e.stopPropagation(); delete S.plan[dclr.dataset.dayclr]; save(); renderPlan(); return; }
  const day = hit('[data-day]');
  if (day) { dayPicker(+day.dataset.day); return; }

  /* spíž */
  const pn = hit('[data-pantry]');
  if (pn) {
    const k = pn.dataset.pantry;
    S.pantry[k] = !S.pantry[k]; if (!S.pantry[k]) delete S.pantry[k];
    save(); renderPantry(); return;
  }

  /* sheet */
  if (hit('[data-close]')) { closeSheet(); return; }

  /* nav */
  const nb = hit('#nav button');
  if (nb) { go(nb.dataset.go); return; }
});

/* ---------- sheety: nákup, plán ---------- */
function addCartSheet(id) {
  const r = byId[id], ratio = ratioOf(r);
  const rows = r.ing.map((t, i) => {
    const txt = t.replace(/<[^>]*>/g, '');
    const owned = ownedLine(txt);
    return '<label class="item"><input type="checkbox" data-ci="' + i + '"' + (owned ? '' : ' checked') + '>' +
      '<span>' + scaleIng(txt, ratio) + (owned ? '<span class="sub">máš ve spíži</span>' : '') + '</span></label>';
  }).join('');
  sheet('Přidat na nákup', rows +
    '<div style="padding:14px 20px 0"><button class="btn" id="do-addcart" style="--accent:var(--' + r.sec + ')">Přidat vybrané</button></div>');
  $('#do-addcart').onclick = () => {
    const picks = $$('#sheet-box [data-ci]').filter(c => c.checked).map(c => scaleText(r.ing[+c.dataset.ci], ratio));
    if (!picks.length) { closeSheet(); return; }
    cartAdd(picks, r.name); closeSheet(); toast(picks.length + ' položek na nákupu');
  };
}
function planSheet(id) {
  sheet('Zařadit do týdne', DAYS.map((d, i) =>
    '<button class="item" data-setday="' + i + '"><span class="em">' + DAYS_S[i] + '</span><span>' + d +
    (S.plan[i] ? '<span class="sub">teď: ' + esc(byId[S.plan[i]] ? byId[S.plan[i]].name : '') + '</span>' : '') + '</span></button>').join(''));
  $$('#sheet-box [data-setday]').forEach(b => b.onclick = () => {
    S.plan[b.dataset.setday] = id; save(); closeSheet(); toast(DAYS[b.dataset.setday] + ' — ' + byId[id].name);
  });
}
function dayPicker(day) {
  sheet(DAYS[day], '<div style="padding:0 20px 10px"><div class="search"><input id="pick-q" placeholder="Hledat recept…"></div></div><div id="pick-list"></div>');
  const draw = q => {
    const nq = norm(q || '');
    $('#pick-list').innerHTML = R.filter(r => !nq || norm(r.name + ' ' + r.sub).indexOf(nq) >= 0).slice(0, 60)
      .map(r => '<button class="item" data-pick="' + r.id + '"><span class="em">•</span><span>' + esc(r.name) +
        '<span class="sub">' + esc(SEC[r.sec].name + ' · ' + r.time) + '</span></span></button>').join('');
    $$('#pick-list [data-pick]').forEach(b => b.onclick = () => {
      S.plan[day] = b.dataset.pick; save(); closeSheet(); renderPlan();
    });
  };
  draw('');
  $('#pick-q').oninput = e => draw(e.target.value);
}

/* ---------------- start ---------------- */
function fatal(msg) {
  document.getElementById('cards').innerHTML =
    '<div class="empty"><b>Aplikace se nespustila</b>' + esc(msg) + '</div>';
}
async function boot() {
  try {
    DATA = window.__DATA__ || await (await fetch('data.json')).json();
  } catch (e) {
    return fatal('Nepodařilo se načíst recepty. Otevři soubor v Safari, ne v náhledu.');
  }
  R = DATA.recipes; R.forEach(r => byId[r.id] = r);
  PANTRY = DATA.pantry.buy.concat(DATA.pantry.have);
  if (!S.prefs.pantryInit) {
    DATA.pantry.have.forEach(i => { S.pantry[pantryKey(i)] = true; });
    S.prefs.pantryInit = true; save();
  }
  try { PHOTOS = await IDB.all(); } catch (e) { PHOTOS = {}; }
  try { clearTimeout(window.__BOOT_TIMER__); } catch (e) {}
  applyTheme(); renderHome(); navDot(); renderCart();
  if (!S.prefs.seenGuide) { S.prefs.seenGuide = true; save(); setTimeout(infoSheet, 600); }

  /* hledání */
  $('#btn-search').onclick = () => {
    const b = $('#searchbar'); b.hidden = !b.hidden;
    $('#btn-search').classList.toggle('on', !b.hidden);
    if (!b.hidden) $('#q').focus(); else { $('#q').value = ''; filters.q = ''; renderHome(); }
  };
  $('#q').oninput = e => { filters.q = e.target.value; renderHome(); };
  $('#q-clear').onclick = () => { $('#q').value = ''; filters.q = ''; renderHome(); $('#q').focus(); };
  $('#btn-settings').onclick = () => go('set');
  $('#btn-info').onclick = infoSheet;
  $('#set-info2').onclick = infoSheet;
  $('#lucky').onclick = () => {
    const l = list(); if (!l.length) return toast('Nic k výběru');
    openDetail(l[Math.floor(Math.random() * l.length)].id);
  };
  $('#chips').addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    if (b.dataset.sec) filters.sec = filters.sec === b.dataset.sec ? null : b.dataset.sec;
    else filters[b.dataset.f] = !filters[b.dataset.f];
    renderHome();
  });

  /* nákup */
  $('#cart-list').addEventListener('keydown', e => {
    if (e.target.id === 'cart-new' && e.key === 'Enter') addNew();
  });
  $('#cart-list').addEventListener('click', e => { if (e.target.id === 'cart-add') addNew(); });
  function addNew() {
    const i = $('#cart-new'); if (!i || !i.value.trim()) return;
    cartAdd([i.value.trim()], ''); i.value = ''; setTimeout(() => $('#cart-new').focus(), 30);
  }
  $('#cart-share').onclick = async () => {
    const txt = cartText();
    if (navigator.share) { try { await navigator.share({title: 'Nákup', text: txt}); return; } catch (e) { return; } }
    try { await navigator.clipboard.writeText(txt); toast('Zkopírováno do schránky'); } catch (e) { toast('Sdílení tu nejde'); }
  };
  $('#cart-clear-done').onclick = () => { S.cart = S.cart.filter(c => !c.done); save(); renderCart(); navDot(); };
  $('#cart-clear').onclick = () => { if (confirm('Vyprázdnit celý nákupní seznam?')) { S.cart = []; save(); renderCart(); navDot(); } };

  /* plán */
  $('#plan-tocart').onclick = () => {
    let n = 0;
    Object.keys(S.plan).forEach(d => {
      const r = byId[S.plan[d]]; if (!r) return;
      const items = r.ing.filter(t => !/^[A-ZÁ-Ž][^:]{2,28}:$/.test(t.trim())).map(t => scaleText(t, ratioOf(r)));
      cartAdd(items, r.name); n += items.length;
    });
    toast(n ? n + ' položek na nákupu' : 'Plán je prázdný');
  };
  $('#plan-clear').onclick = () => { S.plan = {}; save(); renderPlan(); };

  /* nastavení */
  $('#set-theme').onclick = () => {
    const o = ['auto', 'light', 'dark'];
    S.prefs.theme = o[(o.indexOf(S.prefs.theme) + 1) % 3]; save(); applyTheme();
  };
  $('#set-wake').onclick = () => { S.prefs.wake = !S.prefs.wake; save(); applyTheme(); };
  $('#set-offline').onclick = async () => {
    if (window.__IMG__) return toast('Fotky jsou už součástí souboru');
    if (!('caches' in window)) return toast('Tenhle prohlížeč to neumí');
    const urls = R.filter(r => r.img).map(r => r.img)
      .concat((DATA.sections || []).map(s => s.hero).filter(Boolean), DATA.cover ? [DATA.cover] : []);
    const c = await caches.open('kucharka-img-v1');
    let n = 0;
    $('#offline-v').textContent = '0 %';
    for (const u of urls) {
      try { await c.add(u); } catch (e) {}
      n++; $('#offline-v').textContent = Math.round(n / urls.length * 100) + ' %';
    }
    $('#offline-v').textContent = 'Staženo';
    toast('Fotky jsou v telefonu — kuchařka funguje offline');
  };
  $('#set-export').onclick = exportData;
  $('#set-import').onclick = () => {
    const i = $('#backup-in'); i.value = '';
    i.onchange = () => {
      const f = i.files[0]; if (!f) return;
      const fr = new FileReader();
      fr.onload = () => {
        try {
          const d = JSON.parse(fr.result);
          if (!d.state) throw 0;
          S = Object.assign(JSON.parse(JSON.stringify(DEF)), d.state);
          localStorage.setItem(KEY, JSON.stringify(S));
          if (d.photos) Object.keys(d.photos).forEach(k => { PHOTOS[k] = d.photos[k]; IDB.put(k, d.photos[k]); });
          applyTheme(); renderHome(); renderCart(); navDot(); toast('Záloha obnovena');
        } catch (e) { toast('Soubor se nepodařilo přečíst'); }
      };
      fr.readAsText(f);
    };
    i.click();
  };
  $('#set-reset').onclick = () => {
    if (!confirm('Smazat oblíbené, poznámky, nákup, plán i vlastní fotky?')) return;
    localStorage.removeItem(KEY); S = load();
    Object.keys(PHOTOS).forEach(k => IDB.del(k)); PHOTOS = {};
    applyTheme(); renderHome(); renderCart(); navDot(); renderStats(); toast('Hotovo, čistý stůl');
  };
  $('#set-install').onclick = () => sheet('Přidat na plochu', '<div style="padding:4px 20px 10px;font-size:15px;line-height:1.6;color:var(--soft)">' +
    '1. Otevři tuhle stránku v Safari.<br>2. Klepni na ikonu sdílení (čtvereček se šipkou).<br>3. Vyber <b>Přidat na plochu</b>.<br>4. Potvrď <b>Přidat</b>.<br><br>' +
    'Aplikace se pak spouští na celou obrazovku a funguje i bez internetu.</div>');

  /* poznámka: ukládat průběžně */
  document.addEventListener('input', e => {
    if (e.target.id === 'note' && curDetail) {
      const c = S.cooked[curDetail] = S.cooked[curDetail] || {n: 0};
      c.note = e.target.value; save();
    }
  });

  /* klávesnice (a pro jistotu) */
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { if ($('#sheet').classList.contains('on')) closeSheet(); else if (curCook) closeCook(); else if (curDetail) closeDetail(); }
    if (curCook && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      const r = byId[curCook];
      cookStep = Math.max(0, Math.min(r.steps.length - 1, cookStep + (e.key === 'ArrowRight' ? 1 : -1)));
      renderCook();
    }
  });

  try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme); } catch (e) {}

  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
boot().catch(e => {
  try { fatal('Chyba: ' + (e && e.message ? e.message : e)); } catch (_) {}
});
})();
