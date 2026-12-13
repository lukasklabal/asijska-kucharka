/* Kuchařka – Vietnam, Korea, Japonsko
   Offline PWA, čisté JS bez závislostí. Design „Magazín“. */
(function () {
'use strict';

/* =================== pomocníci =================== */
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const ico = (n, cls) => '<svg class="i' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#i-' + n + '"/></svg>';
const plural = (n, one, few, many) => n === 1 ? one : (n >= 2 && n <= 4 ? few : many);
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const DAYS = ['Pondělí','Úterý','Středa','Čtvrtek','Pátek','Sobota','Neděle'];
const SEC = {
  vn: {name:'Vietnam'}, kr: {name:'Korea'}, jp: {name:'Japonsko'}, su: {name:'Sushi'}, hw: {name:'Havaj'}
};
const SEC_ORDER = ['vn','kr','jp','su','hw'];

/* Česká typografie při vykreslení. data.json zůstává beze změny.
   Vrací HTML (vstup se escapuje). */
function cz(t) {
  let s = esc(t)
    .replace(/„([^„]*?)&quot;/g, '„$1“')
    .replace(/ [—-] /g, ' – ')
    .replace(/(\d) (g|kg|ml|l|dl|cm|mm|min|minut|minuty|hod|hodin|hodiny|°C|%|ks)(?=[\s,.;:)]|$)/g, '$1 $2');
  const prep = /(^|[\s(„])([ksvzouaiKSVZOUAI]) /g;
  s = s.replace(prep, '$1$2 ').replace(prep, '$1$2 ');
  return s;
}

/* =================== stav =================== */
const KEY = 'kucharka.v1';
const DEF = {fav:{}, cooked:{}, cart:[], plan:{}, pantry:{}, serv:{}, ingdone:{}, cookStep:{}, timers:[], timing:{},
  prefs:{theme:'auto', wake:true}};
const clone = o => JSON.parse(JSON.stringify(o));
let S = load();

/* Načte a zkontroluje data z předchozích verzí. Nic nemaže, jen doplní chybějící. */
function migrate(raw) {
  const s = Object.assign(clone(DEF), raw || {});
  s.prefs = Object.assign({}, DEF.prefs, (raw && raw.prefs) || {});
  ['fav','cooked','plan','pantry','serv','ingdone','cookStep','timing'].forEach(k => {
    if (!s[k] || typeof s[k] !== 'object' || Array.isArray(s[k])) s[k] = {};
  });
  if (!Array.isArray(s.cart)) s.cart = [];
  s.cart = s.cart.filter(c => c && typeof c.t === 'string')
    .map(c => ({t: c.t, src: Array.isArray(c.src) ? c.src : (c.src ? [String(c.src)] : []), done: !!c.done}));
  if (!Array.isArray(s.timers)) s.timers = [];
  s.timers = s.timers.filter(t => t && isFinite(t.end) && isFinite(t.total));
  s.v = 2;
  return s;
}
function load() {
  try { return migrate(JSON.parse(localStorage.getItem(KEY) || '{}')); }
  catch (e) { return migrate({}); }
}
let saveT = null;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(saveNow, 120);
}
function saveNow() {
  clearTimeout(saveT);
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch (e) { toast('Úložiště telefonu je plné'); }
}
window.addEventListener('pagehide', saveNow);

/* =================== vlastní fotky (IndexedDB) =================== */
const IDB = {
  db: null,
  open() {
    return new Promise(res => {
      if (this.db) return res(this.db);
      if (this.dead || !window.indexedDB) return res(null);
      let rq;
      try { rq = indexedDB.open('kucharka-fotky', 1); } catch (e) { this.dead = true; return res(null); }
      if (!rq) { this.dead = true; return res(null); }
      rq.onupgradeneeded = () => { try { rq.result.createObjectStore('p'); } catch (e) {} };
      rq.onsuccess = () => { this.db = rq.result; res(this.db); };
      rq.onerror = () => { this.dead = true; res(null); };
      rq.onblocked = () => res(null);
      setTimeout(() => res(this.db || null), 2500);
    });
  },
  async all() {
    const db = await this.open().catch(() => null);
    if (!db) return {};
    return new Promise(res => {
      const out = {};
      try {
        const rq = db.transaction('p').objectStore('p').openCursor();
        rq.onsuccess = e => { const c = e.target.result; if (c) { out[c.key] = c.value; c.continue(); } else res(out); };
        rq.onerror = () => res(out);
      } catch (e) { res(out); }
    });
  },
  async put(k, v) { try { const db = await this.open(); if (db) db.transaction('p', 'readwrite').objectStore('p').put(v, k); } catch (e) {} },
  async del(k) { try { const db = await this.open(); if (db) db.transaction('p', 'readwrite').objectStore('p').delete(k); } catch (e) {} }
};

let DATA = null, R = [], byId = {}, PHOTOS = {};
const photoOf = r => PHOTOS[r.id] || r.img || '';
/* malý náhled (img/t/) pro řádky seznamu; vlastní fotka má přednost */
const thumbOf = r => PHOTOS[r.id] || (r.img ? r.img.replace(/^img\//, 'img/t/') : '');

/* =================== oznámení =================== */
let toastT = null;
let toastAct = null;
function toast(msg, act) {
  const el = $('#toast'), sp = $('span', el);
  sp.textContent = msg; toastAct = act || null;
  if (act) { const b = document.createElement('button'); b.type = 'button'; b.id = 'toast-act'; b.textContent = act.label; sp.appendChild(b); }
  el.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => { el.classList.remove('on'); toastAct = null; }, act ? 5000 : 2400);
}

/* =================== množství a přepočet =================== */
const FRAC = {'½':.5,'¼':.25,'¾':.75,'⅓':1/3,'⅔':2/3,'⅛':.125};
const SKIP = /^\s*(mm|cm3|min\b|min\.|minut|hod|°|%|st\b|dní|dnů|x\b|×)/i;
/* zaokrouhlení na míry, které jdou v kuchyni odměřit */
function fmtNum(n) {
  if (n >= 100) return String(Math.round(n / 5) * 5).replace(/\B(?=(\d{3})+$)/g, '\u00a0');
  if (n >= 10) return String(Math.round(n));
  if (n < .2) return '⅛';
  const whole = Math.floor(n), fr = n - whole;
  const map = [[0,''],[.25,'¼'],[1/3,'⅓'],[.5,'½'],[2/3,'⅔'],[.75,'¾'],[1,'']];
  let best = map[0];
  for (const m of map) if (Math.abs(fr - m[0]) <= Math.abs(fr - best[0]) + 1e-9) best = m;
  const w = whole + (best[0] === 1 ? 1 : 0);
  return best[1] ? (w ? w : '') + best[1] : String(w);
}
/* tvar jednotky podle čísla: 1 lžíce, 2 lžíce, 5 lžic, 1½ lžíce */
const UFORMS = [['lžíce','lžíce','lžic','lžíce'],['lžička','lžičky','lžiček','lžičky'],['stroužek','stroužky','stroužků','stroužku'],
  ['plátek','plátky','plátků','plátku'],['hrnek','hrnky','hrnků','hrnku'],['list','listy','listů','listu'],['svazek','svazky','svazků','svazku']];
const UIDX = {}; UFORMS.forEach((f, i) => f.forEach(w => { UIDX[w] = i; }));
function unitForm(num, unit) {
  const i = UIDX[unit]; if (i == null) return unit;
  const f = UFORMS[i];
  if (/[^\d]/.test(num)) return f[3];
  const n = +num;
  return n === 1 ? f[0] : n >= 2 && n <= 4 ? f[1] : f[2];
}
function parseNum(t) {
  t = t.trim();
  if (FRAC[t] != null) return FRAC[t];
  if (/^\d+\s*\/\s*\d+$/.test(t)) { const p = t.split('/'); return +p[0] / +p[1]; }
  return parseFloat(t.replace(',', '.'));
}
const NUM_RE = /\([^)]*\)|(\d+\s*\/\s*\d+|[½¼¾⅓⅔⅛]|\d+(?:[.,]\d+)?)(\s*[–—-]\s*(\d+(?:[.,]\d+)?))?/g;
/* HTML s přepočtenými množstvími; vstup se escapuje */
function ingHTML(text, ratio) {
  const src = cz(text);
  const r = ratio || 1;
  return src.replace(NUM_RE, (m, a, rng, b, off, whole) => {
    if (m.charAt(0) === '(') return m;
    if (SKIP.test(whole.slice(off + m.length))) return m;
    const v1 = parseNum(a);
    if (!isFinite(v1)) return m;
    if (Math.abs(r - 1) < .001 && !/\//.test(a)) return m;
    let out = fmtNum(v1 * r);
    if (b != null) out += '–' + fmtNum(parseNum(b) * r);
    return out;
  }).replace(Math.abs(r - 1) < .001 ? /$^/ : /([\d½¼¾⅓⅔⅛]+(?:,\d+)?)([\s\u00a0]+)(lžíce|lžic|lžička|lžičky|lžiček|stroužek|stroužky|stroužků|plátek|plátky|plátků|hrnek|hrnky|hrnků|list|listy|listů|svazek|svazky|svazků)(?=[\s,.;:)]|$)/g,
    (m, n, sp, u) => n + sp + unitForm(n.split('–').pop(), u));
}
const stripTags = h => String(h).replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/ /g, ' ');
const scaleText = (t, ratio) => stripTags(ingHTML(t, ratio));
/* základní počet porcí – jen když je v datech celé číslo (ne „250 ml“) */
const baseServ = r => /^\d+$/.test(String(r.serv).trim()) ? parseInt(r.serv, 10) : 0;
const servOf = r => { const b = baseServ(r); if (!b) return 0; const v = +S.serv[r.id]; return v >= 1 && v <= 50 ? v : b; };
const ratioOf = r => { const b = baseServ(r); return b ? servOf(r) / b : 1; };
const isHead = t => /^[A-ZÁ-Ž][^:]{2,28}:$/.test(t.trim());
/* čistá voda (ne „voda + dashi“) se nekupuje */
const isWater = t => /^([\d.,\s]*(ml|l)\s+)?(ledov\w+ |studen\w+ |perliv\w+ )?vody$|^miska vody/.test(norm(t).replace(/\([^)]*\)/g, '').trim());

/* množství na začátku suroviny do vlastního sloupce */
const UNIT = '(?:kg|g|ml|dl|l|cm|mm|lžíce|lžic|lžička|lžičky|lžiček|stroužky|stroužek|stroužků|plátky|plátků|plátek|hrnek|hrnky|hrnků|ks|kusy|listy|list|svazek|svazky|hrst|hrsti|špetka|vejce)';
const QRE = new RegExp('^((?:\\d+(?:[.,]\\d+)?|\\d+\\s*\\/\\s*\\d+|[½¼¾⅓⅔⅛])(?:\\s*[–-]\\s*\\d+(?:[.,]\\d+)?)?(?:\\s+' + UNIT + '(?=\\s))?)\\s+(.+)$');
function splitIng(t) {
  const m = QRE.exec(t.trim());
  return m ? {q: m[1], name: m[2]} : {q: '', name: t.trim()};
}

/* =================== časy =================== */
function minutesOf(r) {
  const m = /(\d+)\s*(min|hod)/i.exec(r.time); if (!m) return 999;
  return +m[1] * (/hod/i.test(m[2]) ? 60 : 1);
}
const quick = r => minutesOf(r) <= 30 && !/\+/.test(r.time);
function durWord(m) {
  if (m >= 60 && m % 60 === 0) { const h = m / 60; return h + ' ' + (h === 1 ? 'hodiny' : 'hodin'); }
  return m + ' minut';
}
function stepHTML(text, i) {
  return cz(text).replace(/(\d+(?:[.,]\d+)?)((?:\s| )*[–—-](?:\s| )*(\d+(?:[.,]\d+)?))?(?:\s| )*(hodiny|hodin|hodinu|hod\.?|minuty|minut|min\.?|sekund|vteřin)/gi,
    (m, a, rr, b, unit) => {
      const v = parseNum(b || a);
      if (!isFinite(v)) return m;
      const u = unit.toLowerCase();
      const mult = u.indexOf('hod') === 0 ? 3600 : (u.indexOf('sek') === 0 || u.indexOf('vte') === 0) ? 1 : 60;
      const secs = Math.round(v * mult);
      if (secs < 30 || secs > 6 * 3600) return m;
      return '<button class="tmr" data-timer="' + secs + '" data-step="' + (i + 1) + '" aria-label="Spustit časovač ' + esc(stripTags(m)) + '">' +
        ico('timer') + m.replace(/ /g, ' ') + '</button>';
    });
}

/* =================== časovače (podle času konce, přežijí zhasnutí i zavření) =================== */
let tick = null, actx = null;
function unlockAudio() {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
  } catch (e) {}
}
document.addEventListener('pointerdown', unlockAudio, {passive: true});
const leftOf = t => Math.max(0, Math.ceil((t.end - Date.now()) / 1000));
const clock = s => (s >= 3600 ? Math.floor(s / 3600) + ':' + String(Math.floor(s % 3600 / 60)).padStart(2, '0') : Math.floor(s / 60)) + ':' + String(s % 60).padStart(2, '0');
function addTimer(secs, label, rid, step) {
  unlockAudio();
  S.timers.push({id: Date.now() + '-' + Math.round(Math.random() * 1e4), end: Date.now() + secs * 1000, total: secs, label, rid, step, done: false});
  save(); renderTimers(); runTick();
  if (!curCook) toast('Časovač běží: ' + clock(secs));
}
function runTick() {
  if (tick || !S.timers.length) return;
  tick = setInterval(() => {
    let ch = false;
    S.timers.forEach(t => { if (!t.done && leftOf(t) === 0) { t.done = true; ch = true; ring(); } });
    if (ch) save();
    renderTimers();
    if (!S.timers.length) { clearInterval(tick); tick = null; }
  }, 500);
}
function ring() {
  try {
    unlockAudio();
    if (actx) [0, .4, .8, 1.2].forEach(d => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.frequency.value = d % .8 ? 660 : 880; o.connect(g); g.connect(actx.destination);
      g.gain.setValueAtTime(.0001, actx.currentTime + d);
      g.gain.exponentialRampToValueAtTime(.35, actx.currentTime + d + .02);
      g.gain.exponentialRampToValueAtTime(.0001, actx.currentTime + d + .3);
      o.start(actx.currentTime + d); o.stop(actx.currentTime + d + .35);
    });
  } catch (e) {}
  try { if (navigator.vibrate) navigator.vibrate([250, 120, 250]); } catch (e) {}
}
function timerHTML(t) {
  const left = leftOf(t);
  return '<div class="timer' + (t.done ? ' done' : '') + '" role="timer">' +
    '<span class="v">' + (t.done ? 'Hotovo' : clock(left)) + '</span>' +
    '<span class="l"><b>' + esc(t.label) + '</b>' + (t.step ? 'krok ' + t.step : '') + '</span>' +
    '<button class="ib" data-tstop="' + esc(t.id) + '" aria-label="' + (t.done ? 'Zavřít' : 'Zrušit') + ' časovač">' + ico('close') + '</button></div>';
}
function renderTimers() {
  const html = S.timers.map(timerHTML).join('');
  const dock = $('#dock');
  dock.innerHTML = curCook ? '' : html;
  const ck = $('#ck-timers'); if (ck) ck.innerHTML = html;
  const h = curCook || !S.timers.length ? 0 : dock.offsetHeight + 8;
  document.documentElement.style.setProperty('--dock-h', h + 'px');
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    let ch = false;
    S.timers.forEach(t => { if (!t.done && leftOf(t) === 0) { t.done = true; ch = true; ring(); } });
    if (ch) save();
    renderTimers();
    if (curCook && S.prefs.wake) lockWake();
  }
});

/* =================== spíž =================== */
let PANTRY = [];
/* klíče spíže zůstávají stejné jako v původní verzi (kvůli uloženým datům) */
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
const pantryKey = item => norm(item.split('—')[0].split('(')[0].trim());
const pantryHas = item => !!S.pantry[pantryKey(item)];
const reCache = {};
function pantryRe(item) {
  const k = pantryKey(item);
  if (reCache[k] !== undefined) return reCache[k];
  const src = PMATCH[k] || k.split(/[^a-z0-9]+/).filter(w => w.length > 3).map(w => w.slice(0, 5)).join('.*');
  try { reCache[k] = new RegExp(src, 'i'); } catch (e) { reCache[k] = null; }
  return reCache[k];
}
function exoticFor(r) { const hay = norm(r.ing.join(' | ')); return PANTRY.filter(p => { const re = pantryRe(p); return re && re.test(hay); }); }
const missingFor = r => exoticFor(r).filter(p => !pantryHas(p));
function ownedLine(text) { const t = norm(text); return PANTRY.some(p => { const re = pantryRe(p); return pantryHas(p) && re && re.test(t); }); }

/* =================== filtry =================== */
let filters = {sec: null, quick: false, easy: false, fav: false, pantry: false, q: ''};
const anyFilter = () => filters.quick || filters.easy || filters.fav || filters.pantry || !!filters.q.trim();
function list() {
  const q = norm(filters.q).trim();
  return R.filter(r => {
    if (filters.sec && r.sec !== filters.sec) return false;
    if (filters.quick && !quick(r)) return false;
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

/* =================== domů =================== */
const secInfo = k => (DATA.sections || []).find(s => s.key === k) || {key: k, title: SEC[k].name, sub: ''};
function favBtn(r, cls) {
  const on = !!S.fav[r.id];
  return '<button class="fav ' + (cls || '') + '" data-fav="' + r.id + '" aria-pressed="' + on + '" aria-label="Oblíbené: ' + esc(r.name) + '">' +
    ico('heart', on ? 'fill' : '') + '</button>';
}
function metaHTML(r) {
  const c = S.cooked[r.id];
  return '<p class="meta"><b>' + cz(r.time) + '</b><span>' + esc(r.diff) + '</span>' +
    (c && c.n ? '<span>uvařeno ' + c.n + '×</span>' : '') + '</p>';
}
const imgTag = (r, small, first) => '<img src="' + esc(small ? thumbOf(r) : photoOf(r)) + '" alt="" ' + (first ? 'fetchpriority="high"' : 'loading="lazy"') +
  ' decoding="async" width="' + (r.w || 1200) + '" height="' + (r.h || 800) + '" data-vt="' + r.id + '">';
function leadHTML(r, first) {
  return '<article class="lead" data-sec="' + r.sec + '"><a href="#' + r.id + '" data-open="' + r.id + '">' +
    '<div class="ph">' + imgTag(r, false, first) + '</div><div class="tx"><span class="no">' + esc(r.num) + '</span>' +
    '<h3 class="disp">' + cz(r.name) + '</h3><p class="sub">' + cz(r.sub) + '</p>' + metaHTML(r) + '</div></a>' + favBtn(r, 'on-ph') + '</article>';
}
function duoHTML(r) {
  return '<article class="duo-it" data-sec="' + r.sec + '"><a href="#' + r.id + '" data-open="' + r.id + '">' +
    '<div class="ph">' + imgTag(r) + '</div><h3 class="disp">' + cz(r.name) + '</h3><p class="sub">' + cz(r.sub) + '</p>' +
    '<p class="meta"><b>' + cz(r.time) + '</b></p></a>' + favBtn(r, 'on-ph') + '</article>';
}
function rowHTML(r) {
  return '<article class="row" data-sec="' + r.sec + '"><a href="#' + r.id + '" data-open="' + r.id + '">' +
    '<div class="ph">' + imgTag(r, true) + '</div><span class="tx"><h3 class="disp">' + cz(r.name) + '</h3>' +
    '<span class="sub">' + cz(r.sub) + '</span><span class="meta"><b>' + cz(r.time) + '</b>' +
    (S.cooked[r.id] && S.cooked[r.id].n ? '<span>uvařeno ' + S.cooked[r.id].n + '×</span>' : '') + '</span></span></a>' +
    favBtn(r) + '</article>';
}
function blockHTML(l, first) {
  /* rytmus: jedna velká, dvojice, pak řádky */
  if (!l.length) return '';
  let h = leadHTML(l[0], first);
  if (l.length >= 3) h += '<div class="duo">' + duoHTML(l[1]) + duoHTML(l[2]) + '</div>' + l.slice(3).map(rowHTML).join('');
  else h += l.slice(1).map(rowHTML).join('');
  return h;
}
function openerHTML(k, l, withHero) {
  const s = secInfo(k), mins = l.map(minutesOf).filter(m => m < 999);
  const span = mins.length > 1 ? 'od ' + durWord(Math.min.apply(0, mins)) + ' do ' + durWord(Math.max.apply(0, mins)) : '';
  return '<header class="open tex" data-sec="' + k + '">' +
    (withHero && s.hero ? '<div class="hero"><img src="' + esc(s.hero) + '" alt="" decoding="async"></div>' : '') +
    '<h2 class="disp">' + esc(s.title || SEC[k].name) + '</h2>' +
    (s.sub ? '<p class="disp-i">' + cz(s.sub) + '</p>' : '') +
    '<p class="n">' + l.length + ' ' + plural(l.length, 'recept', 'recepty', 'receptů') + (span ? ' · ' + span : '') + '</p></header>';
}
function renderIdx() {
  const items = [['', 'Vše', R.length]].concat(SEC_ORDER.map(k => [k, SEC[k].name, R.filter(r => r.sec === k).length]));
  $('#idx').innerHTML = items.map(([k, n, c]) =>
    '<button data-sec="' + (k || 'all') + '" data-idx="' + k + '" aria-pressed="' + ((filters.sec || '') === k) + '">' + n + '<sup>' + c + '</sup></button>').join('');
}
function renderFilt() {
  const f = [['quick','Do 30 minut'],['easy','Snadné'],['fav','Oblíbené'],['pantry','Mám doma']];
  $('#filt').innerHTML = f.map(([k, l]) => '<button class="tg" data-f="' + k + '" aria-pressed="' + !!filters[k] + '">' + l + '</button>').join('');
}
function renderHome() {
  const l = list();
  let h = '';
  if (!anyFilter() && !filters.sec) {
    h = SEC_ORDER.map((k, i) => { const s = l.filter(r => r.sec === k); return '<section class="sec" data-sec="' + k + '">' + openerHTML(k, s) + blockHTML(s, i === 0) + '</section>'; }).join('');
  } else if (!anyFilter()) {
    h = '<section class="sec" data-sec="' + filters.sec + '">' + openerHTML(filters.sec, l, true) + blockHTML(l) + '</section>';
  } else if (l.length) {
    h = '<p class="res">' + l.length + ' ' + plural(l.length, 'recept', 'recepty', 'receptů') + '</p>' + l.map(rowHTML).join('');
  } else {
    h = '<div class="empty">' + emptyImg('search') + '<b>Nic se netrefilo</b><p>Zkus jiné slovo nebo vypni některý filtr.</p></div>';
  }
  $('#feed').innerHTML = h;
  renderIdx(); renderFilt(); renderRails();
  $('#dek-n').textContent = R.length + ' receptů';
  $('#hello').textContent = hello();
}

/* =================== domů: karusely =================== */
function hello() {
  const h = new Date().getHours();
  return h >= 5 && h < 10 ? 'Dobré ráno' : h >= 10 && h < 12 ? 'Dobré dopoledne' : h >= 12 && h < 18 ? 'Dobré odpoledne' : 'Dobrý večer';
}
/* pořadí se mění každý den, ale během dne drží */
function dayShuffle(arr) {
  const d = new Date(); let x = d.getFullYear() * 372 + d.getMonth() * 31 + d.getDate();
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { x = (x * 9301 + 49297) % 233280; const j = Math.floor(x / 233280 * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}
function rcHTML(r) {
  return '<article class="rc" data-sec="' + r.sec + '"><a href="./?r=' + r.id + '" data-open="' + r.id + '"><div class="ph">' + imgTag(r) + '</div>' +
    '<h3 class="disp">' + cz(r.name) + '</h3><p class="meta"><b>' + cz(r.time) + '</b><span>' + esc(r.diff) + '</span></p></a>' + favBtn(r, 'on-ph') + '</article>';
}
function railHTML(id, title, inner, more) {
  return '<section class="rail" aria-labelledby="rl-' + id + '"><div class="rail-h"><h2 class="disp" id="rl-' + id + '">' + title + '</h2>' + (more || '') + '</div>' +
    '<div class="car">' + inner + '</div></section>';
}
function contHTML(r, label, sub, pct) {
  return '<div class="cont" data-sec="' + r.sec + '"><a class="ct" href="#' + r.id + '" data-open="' + r.id + '"><span class="ph"><img src="' + esc(thumbOf(r)) + '" alt="" decoding="async"></span>' +
    '<span class="t"><small>' + label + '</small><b class="disp">' + cz(r.name) + '</b><span>' + sub + '</span>' +
    (pct != null ? '<i class="bar" style="--p:' + pct + '%"></i>' : '') + '</span></a>' +
    '<button class="go" data-cook="' + r.id + '" aria-label="' + (pct != null ? 'Pokračovat ve vaření: ' : 'Začít vařit: ') + esc(r.name) + '">' + ico('play', 'fill') + '</button></div>';
}
function renderRails() {
  let h = '';
  const today = byId[S.plan[(new Date().getDay() + 6) % 7]];
  const going = Object.keys(S.cookStep).filter(id => byId[id] && S.cookStep[id] > 0).slice(0, 2);
  if (today && going.indexOf(today.id) < 0) h += contHTML(today, 'Dnes podle plánu', cz(today.time));
  going.forEach(id => { const r = byId[id], n = S.cookStep[id]; h += contHTML(r, 'Rozvařené', 'Krok ' + (n + 1) + ' z\u00a0' + r.steps.length, Math.round(n / r.steps.length * 100)); });
  h += railHTML('cu', 'Kuchyně', SEC_ORDER.filter(k => R.some(r => r.sec === k)).map(k => {
    const s = secInfo(k), l = R.filter(r => r.sec === k), img = s.hero || (l[0] && l[0].img);
    return '<button class="cu" data-cuis="' + k + '" data-sec="' + k + '"><img src="' + esc(img) + '" alt="" loading="lazy" decoding="async">' +
      '<span class="n">' + l.length + ' ' + plural(l.length, 'recept', 'recepty', 'receptů') + '</span>' +
      '<span class="tx"><b class="disp">' + esc(s.title || SEC[k].name) + '</b>' + (s.sub ? '<span class="disp-i">' + cz(s.sub) + '</span>' : '') + '</span></button>';
  }).join(''));
  const q = R.filter(quick);
  if (q.length) h += railHTML('q', 'Do 30 minut', dayShuffle(q).slice(0, 10).map(rcHTML).join(''),
    q.length > 10 ? '<button class="link" data-more="quick">Všech ' + q.length + '</button>' : '');
  const fav = R.filter(r => S.fav[r.id]);
  if (fav.length) h += railHTML('fav', 'Oblíbené', fav.map(rcHTML).join(''),
    fav.length > 3 ? '<button class="link" data-more="fav">Všech ' + fav.length + '</button>' : '');
  if (!S.prefs.tourDone) h = '<div class="tinv"><button class="tinv-b" data-tour><span class="ph"><img src="img/hero-su.webp" alt="" decoding="async"></span>' +
    '<span class="t"><b class="disp">Prohlídka aplikace</b><span>8 krátkých obrazovek, co všechno kuchařka umí</span></span>' + ico('next') + '</button>' +
    '<button class="ib" data-tourhide aria-label="Skrýt pozvánku na prohlídku">' + ico('close') + '</button></div>' + h;
  $('#rails').innerHTML = h;
}
function jumpAll() {
  const y = $('#all-h').getBoundingClientRect().top + scrollY - 8;
  window.scrollTo({top: y, behavior: reduced() ? 'auto' : 'smooth'});
}
function openSearch() {
  document.body.classList.add('searching'); $('#searchbar').hidden = false;
  filters.sec = null; renderHome();
  window.scrollTo(0, 0); $('#q').focus();
}
function closeSearch() {
  document.body.classList.remove('searching'); $('#searchbar').hidden = true;
  $('#q').value = ''; filters.q = ''; $('#q-clear').hidden = true; renderHome();
}
function refreshFavs(id) {
  $$('[data-fav="' + id + '"]').forEach(b => {
    const on = !!S.fav[id];
    b.setAttribute('aria-pressed', on);
    $('svg', b).classList.toggle('fill', on);
  });
}

/* =================== vrstvy a historie (systémové „zpět“) =================== */
const layers = [];
function pushLayer(name) { layers.push(name); try { history.pushState({layer: name, n: layers.length}, ''); } catch (e) {} }
function closeLayer(name) {
  if (layers[layers.length - 1] === name) history.back();
  else { const i = layers.lastIndexOf(name); if (i >= 0) layers.splice(i, 1); hideLayer(name); }
}
let skipPop = 0;
window.addEventListener('popstate', () => { if (skipPop) { skipPop--; return; } const name = layers.pop(); if (name) hideLayer(name); });
function hideLayer(name) {
  if (name === 'sheet') hideSheet();
  else if (name === 'cook') hideCook();
  else if (name === 'detail') hideDetail();
  else if (name === 'settings') hideSettings();
  else if (name === 'tour') hideTour();
}
function syncOverlay() {
  const any = !$('#detail').hidden || !$('#cook').hidden || !$('#settings').hidden || !$('#tour').hidden;
  document.body.classList.toggle('overlay', any);
  renderTimers();
}

/* =================== detail =================== */
let curDetail = null;
function kickHTML(r) {
  const same = R.filter(x => x.sec === r.sec), i = same.indexOf(r) + 1;
  return SEC[r.sec].name + (same.length > 1 ? ', recept ' + i + ' z ' + same.length : '');
}
function titleSize(name) { const n = name.length; return n <= 9 ? 'xl' : n <= 15 ? 'l' : 'm'; }
function ingRows(r) {
  const ratio = ratioOf(r), done = S.ingdone[r.id] || {};
  return r.ing.map((t, i) => {
    if (isHead(t)) return '<li class="head disp-i">' + cz(t) + '</li>';
    const s = splitIng(t), owned = ownedLine(t);
    return '<li><button class="ing" data-ing="' + i + '" aria-pressed="' + !!done[i] + '">' +
      '<span class="q">' + (s.q ? ingHTML(s.q, ratio) : '') + '</span>' +
      '<span class="n">' + ingHTML(s.name, ratio) + (owned ? '<small>doma</small>' : '') + '</span></button></li>';
  }).join('');
}
function servHTML(r) {
  const b = baseServ(r);
  if (!b) return '';
  const v = servOf(r);
  return '<div class="stepper" role="group" aria-label="Počet porcí"><button data-serv="-1" aria-label="Méně porcí"' + (v <= 1 ? ' disabled' : '') + '>' + ico('minus') + '</button>' +
    '<output aria-live="polite">' + v + '</output><button data-serv="1" aria-label="Více porcí"' + (v >= 50 ? ' disabled' : '') + '>' + ico('plus') + '</button></div>';
}
function servNote(r) {
  const b = baseServ(r), any = Object.keys(S.ingdone[r.id] || {}).length;
  const t = b ? (servOf(r) === b ? 'Na ' + b + ' ' + plural(b, 'porci', 'porce', 'porcí') : 'Přepočteno z ' + b + ' na ' + servOf(r) + ' ' + plural(servOf(r), 'porci', 'porce', 'porcí'))
    : 'Množství: ' + esc(r.serv);
  return '<span>' + t + '</span>' + (any ? '<button class="link" data-ingreset>Zrušit odškrtnutí</button>' : '<span>Klepnutím surovinu odškrtneš</span>');
}
function journalHTML(r) {
  const c = S.cooked[r.id] || {}, rate = c.rate || 0;
  return '<div class="stars" role="group" aria-label="Hodnocení">' + [1,2,3,4,5].map(n =>
      '<button data-rate="' + n + '" aria-label="' + n + ' z 5" aria-pressed="' + (rate >= n) + '">' + ico('star', rate >= n ? 'fill' : '') + '</button>').join('') + '</div>' +
    '<p class="cooked"><span>' + (c.n ? 'Uvařeno ' + c.n + '× · naposledy ' + esc(c.last || '').replace(/ /g, '\u00a0') : 'Zatím neuvařeno') + '</span>' +
    '<button class="btn ghost" data-cooked="' + r.id + '">Uvařeno dnes</button></p>';
}
function detailHTML(r) {
  const t = r.time.split('+'), miss = missingFor(r);
  const ph = photoOf(r);
  return '<div class="d-nav" id="d-nav"><div class="in"><button class="ib" data-back aria-label="Zpět">' + ico('back') + '</button>' +
      '<b class="disp">' + cz(r.name) + '</b></div><nav class="jump" aria-label="Části receptu">' +
      '<button data-djump="d-s-ing">Suroviny</button><button data-djump="d-s-steps">Postup</button><button data-djump="d-s-jour">Deník</button></nav></div>' +
    '<div class="d-ph' + (ph ? '' : ' noph') + '">' + (ph ? '<img src="' + esc(ph) + '" alt="" id="d-img" decoding="async">' : '') +
      '<div class="bar"><button class="ib solid" data-back aria-label="Zpět">' + ico('back') + '</button>' +
      '<button class="ib solid" data-photo="' + r.id + '" aria-label="Vlastní fotka">' + ico('camera') + '</button>' +
      favBtn(r, 'ib solid') + '</div></div>' +
    '<header class="d-head"><p class="kick">' + kickHTML(r) + '</p>' +
      '<h1 class="disp t-' + titleSize(r.name) + '">' + cz(r.name) + '</h1><p class="sub">' + cz(r.sub) + '</p></header>' +
    '<dl class="facts tex"><div><dt class="sr">Čas</dt><dd><b>' + cz(t[0].trim()) + '</b><span>' + (t[1] ? '+ ' + cz(t[1].trim()) : 'celkem') + '</span></dd></div>' +
      '<div><dt class="sr">Obtížnost</dt><dd><b>' + esc(r.diff) + '</b><span>obtížnost</span></dd></div>' +
      '<div><dt class="sr">' + (baseServ(r) ? 'Porce' : 'Množství') + '</dt><dd><b>' + esc(r.serv) + '</b><span>' + (baseServ(r) ? plural(baseServ(r), 'porce', 'porce', 'porcí') : 'množství') + '</span></dd></div></dl>' +
    '<p class="lede d-desc">' + cz(r.desc) + '</p>' +
    (miss.length ? '<p class="miss"><b>Chybí ti doma:</b> ' + miss.map(m => { const t = m.split('—')[0].trim(); return cz(t.charAt(0).toLowerCase() + t.slice(1)); }).join(', ') + '</p>' : '') +
    '<div class="sech" id="d-s-ing"><h2 class="disp">Suroviny</h2><span id="d-serv">' + servHTML(r) + '</span></div>' +
    '<p class="d-note" id="d-note">' + servNote(r) + '</p>' +
    '<ul class="ings" id="d-ings">' + ingRows(r) + '</ul>' +
    glossRow(r) +
    '<div class="sech" id="d-s-steps"><h2 class="disp">Postup</h2><span class="small">' + r.steps.length + ' ' + plural(r.steps.length, 'krok', 'kroky', 'kroků') + '</span></div>' +
    '<ol class="steps">' + r.steps.map((s, i) => '<li><span class="sn" aria-hidden="true">' + (i + 1) + '</span><p>' + stepHTML(s, i) + '</p></li>').join('') + '</ol>' +
    (r.tip ? '<aside class="tip"><p class="disp-i">' + cz(r.tip) + '</p></aside>' : '') +
    '<div class="sech" id="d-s-jour"><h2 class="disp">Deník</h2></div>' +
    '<div class="journal" id="d-journal">' + journalHTML(r) + '</div>' +
    '<label class="sr" for="note">Poznámka k receptu</label>' +
    '<textarea class="note" id="note" placeholder="Co příště jinak…" rows="3">' + esc((S.cooked[r.id] || {}).note || '') + '</textarea>' +
    similarHTML(r) +
    '<div class="d-act"><button class="ib line" data-addcart="' + r.id + '" aria-label="Přidat suroviny na nákup">' + ico('bag') + '</button>' +
      '<button class="ib line" data-plan="' + r.id + '" aria-label="Zařadit do plánu">' + ico('cal') + '</button>' +
      '<button class="btn" data-cook="' + r.id + '">' + ico('play', 'fill') + cookLabel(r.id) + '</button></div>';
}
function similarHTML(r) {
  const same = R.filter(x => x.sec === r.sec && x.id !== r.id);
  if (!same.length) return '';
  const i = R.indexOf(r), rest = same.filter(x => R.indexOf(x) > i).concat(same.filter(x => R.indexOf(x) < i));
  return '<div class="d-more">' + railHTML('sim', {vn: 'Další z\u00a0Vietnamu', kr: 'Další z\u00a0Koreje', jp: 'Další z\u00a0Japonska', su: 'Další sushi', hw: 'Další z\u00a0Havaje'}[r.sec] || 'Podobné recepty', rest.slice(0, 8).map(rcHTML).join('')) + '</div>';
}
/* plovoucí lišta detailu: objeví se po odscrollování fotky, zvýrazní aktuální část */
function detailScroll() {
  const d = $('#detail'), nav = $('#d-nav'); if (!nav) return;
  const ph = $('.d-ph', d), lim = ph ? ph.offsetHeight - 80 : 0;
  nav.classList.toggle('on', d.scrollTop > lim);
  let cur = '';
  ['d-s-ing', 'd-s-steps', 'd-s-jour'].forEach(id => { const el = $('#' + id); if (el && el.getBoundingClientRect().top < 140) cur = id; });
  $$('[data-djump]', nav).forEach(b => b.setAttribute('aria-current', b.dataset.djump === cur ? 'true' : 'false'));
}
const cookLabel = id => S.cookStep[id] ? 'Pokračovat krokem ' + (S.cookStep[id] + 1) : 'Začít vařit';
function openDetail(id, srcImg) {
  const r = byId[id]; if (!r) return;
  const d = $('#detail');
  const show = () => {
    curDetail = id;
    d.dataset.sec = r.sec;
    d.innerHTML = detailHTML(r);
    d.hidden = false; d.scrollTop = 0; detailScroll();
    const hi = $('#d-img'); if (hi && srcImg) hi.style.viewTransitionName = 'hero';
    syncOverlay();
  };
  if (!curDetail) pushLayer('detail');
  if (srcImg && document.startViewTransition && !reduced()) {
    srcImg.style.viewTransitionName = 'hero';
    const vt = document.startViewTransition(() => { srcImg.style.viewTransitionName = ''; show(); });
    vt.finished.finally(() => { const hi = $('#d-img'); if (hi) hi.style.viewTransitionName = ''; });
  } else {
    show();
    if (!reduced()) { d.classList.remove('enter'); void d.offsetWidth; d.classList.add('enter'); }
  }
}
function hideDetail() {
  const d = $('#detail'), id = curDetail;
  const target = id && $('#settings').hidden && $$('#s-home img[data-vt="' + id + '"]').find(im => { const b = im.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight; });
  const hide = () => {
    curDetail = null; d.hidden = true; d.innerHTML = '';
    if (target) target.style.viewTransitionName = 'hero';
    syncOverlay();
  };
  const hi = $('#d-img');
  if (target && hi && document.startViewTransition && !reduced() && d.scrollTop < 200) {
    hi.style.viewTransitionName = 'hero';
    const vt = document.startViewTransition(hide);
    vt.finished.finally(() => { target.style.viewTransitionName = ''; });
  } else { hide(); if (target) target.style.viewTransitionName = ''; }
}
function refreshIngs() {
  const r = byId[curDetail]; if (!r) return;
  $('#d-ings').innerHTML = ingRows(r);
  $('#d-serv').innerHTML = servHTML(r);
  $('#d-note').innerHTML = servNote(r);
}
/* deník: n a last zůstávají kvůli zpětné kompatibilitě, hist přidává data (RRRR-MM-DD) */
const isoToday = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const csDate = iso => { const p = iso.split('-'); return +p[2] + '. ' + +p[1] + '. ' + p[0]; };
function lastTime(c) {
  if (c.hist && c.hist.length) return Date.parse(c.hist[c.hist.length - 1]) || 0;
  const m = /(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/.exec(c.last || '');
  return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : 0;
}
function logCooked(id, msg) {
  const prev = S.cooked[id] ? JSON.parse(JSON.stringify(S.cooked[id])) : null;
  const c = S.cooked[id] = S.cooked[id] || {n: 0}, iso = isoToday();
  c.n = (c.n || 0) + 1; c.last = csDate(iso);
  c.hist = (Array.isArray(c.hist) ? c.hist : []).concat(iso).slice(-50);
  save(); afterJournal(id);
  toast(msg, {label: 'Vrátit', fn: () => {
    if (prev) S.cooked[id] = prev; else delete S.cooked[id];
    save(); afterJournal(id); toast('Zápis vrácen');
  }});
}
function afterJournal(id) {
  if (curDetail === id) refreshJournal();
  if (!$('#settings').hidden) renderSettings();
}
function refreshJournal() { const r = byId[curDetail]; if (r) $('#d-journal').innerHTML = journalHTML(r); }

/* =================== vaření =================== */
let curCook = null, cookStep = 0, wakeLock = null;
async function lockWake() {
  if (!('wakeLock' in navigator) || wakeLock) return;
  try { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } catch (e) {}
}
function renderCook() {
  const r = byId[curCook]; if (!r) return;
  const n = r.steps.length, k = cookStep, last = k === n - 1;
  const c = $('#cook');
  c.dataset.sec = r.sec;
  c.innerHTML =
    '<div class="ck-top"><button class="ib" data-cookclose aria-label="Ukončit vaření">' + ico('close') + '</button>' +
      '<span class="nm disp">' + cz(r.name) + '</span><button class="ib" data-cookings aria-label="Suroviny">' + ico('list') + '</button></div>' +
    '<div class="prog" role="progressbar" aria-valuemin="1" aria-valuemax="' + n + '" aria-valuenow="' + (k + 1) + '" aria-label="Postup vaření">' +
      r.steps.map((s, i) => '<i class="' + (i <= k ? 'on' : '') + '"></i>').join('') + '</div>' +
    '<div class="ck-timers" id="ck-timers"></div>' +
    '<div class="ck-body" id="ck-body"><p class="ck-n"><b class="disp">' + (k + 1) + '</b><span>z ' + n + '</span></p>' +
      '<p class="ck-tx disp" aria-live="polite">' + stepHTML(r.steps[k], k) + '</p>' +
      (last ? '' : '<p class="ck-next"><b>Potom:</b> ' + cz(r.steps[k + 1].length > 90 ? r.steps[k + 1].slice(0, 88).replace(/\s\S*$/, '') + '…' : r.steps[k + 1]) + '</p>') + '</div>' +
    '<div class="zones"><button data-cookgo="-1"' + (k === 0 ? ' disabled' : '') + '>' + ico('back') + 'Zpět</button>' +
      (last ? '<button class="go" data-cookdone="' + r.id + '">Hotovo, uvařeno' + ico('check') + '</button>'
            : '<button class="go" data-cookgo="1">Další krok' + ico('next') + '</button>') + '</div>';
  renderTimers();
}
function setStep(k) {
  const r = byId[curCook]; if (!r) return;
  cookStep = Math.max(0, Math.min(r.steps.length - 1, k));
  S.cookStep[curCook] = cookStep; if (!cookStep) delete S.cookStep[curCook];
  save(); renderCook();
}
function openCook(id) {
  const r = byId[id]; if (!r) return;
  if (!curCook) pushLayer('cook');
  curCook = id;
  const saved = S.cookStep[id] || 0;
  cookStep = saved > 0 && saved < r.steps.length ? saved : 0;
  const c = $('#cook'); c.hidden = false;
  renderCook(); syncOverlay();
  if (cookStep) toast('Pokračuješ krokem ' + (cookStep + 1) + ' z ' + r.steps.length);
  if (S.prefs.wake) lockWake();
}
function hideCook() {
  curCook = null;
  $('#cook').hidden = true; $('#cook').innerHTML = '';
  if (wakeLock) { try { wakeLock.release(); } catch (e) {} wakeLock = null; }
  syncOverlay();
  if (curDetail) { const b = $('#detail [data-cook]'); const r = byId[curDetail];
    if (b && r) b.innerHTML = ico('play', 'fill') + cookLabel(r.id); }
}
/* přejetí prstem a klepnutí do levé / pravé části */
(function () {
  let x0 = null, y0 = null, moved = false;
  const el = $('#cook');
  el.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; moved = false; }, {passive: true});
  el.addEventListener('touchmove', () => { moved = true; }, {passive: true});
  el.addEventListener('touchend', e => {
    if (x0 == null || !curCook) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) < 55 || Math.abs(dy) > Math.abs(dx)) return;
    setStep(cookStep + (dx < 0 ? 1 : -1));
  }, {passive: true});
  el.addEventListener('click', e => {
    if (!curCook || e.target.closest('button,a,input')) return;
    if (!e.target.closest('#ck-body')) return;
    const w = el.clientWidth;
    setStep(cookStep + (e.clientX < w * 0.33 ? -1 : 1));
  });
})();

/* =================== nákup =================== */
function cartAdd(items, src) {
  items.forEach(t => {
    const k = norm(t);
    const ex = S.cart.find(c => norm(c.t) === k);
    if (ex) { if (src && ex.src.indexOf(src) < 0) ex.src.push(src); ex.done = false; }
    else S.cart.push({t: t, src: src ? [src] : [], done: false});
  });
  save(); renderCart(); badge();
}
/* --- obchod a oddělení (jen roztřídění, žádná nová fakta) --- */
const DEPTS = [
  ['vyb', 'Vybavení', /podlozk|spejl|folie|makisu|panev|misa a vejir/],
  ['maso', 'Maso a ryby', /hovez|veprov|kurec|kure\b|kuret|bucek|bucku|krkovic|kotlet|slanin|sunk|losos|tunak|krevet|sumec|pangas|tresk|morsk\w* plod|krab|kachn|maso|kosti|kridel|stehn|parek|surimi|jikry|kaviar/],
  ['chlaz', 'Chlazené a vejce', /vejce|vajec|zloutek|mlek|masl[ao]\b|smetan|syr\b|mozzarel|jogurt|tofu|kimchi|gnocchi/],
  ['omacky', 'Omáčky, ocet a koření', /ocet|octa|omack|olej|\bsol[i]?\b|\bsul\b|pepr|cukr|\bmed[u]?\b|koreni|badyan|skoric|hrebic|sezam|vino|vina\b|kecup|majonez|sriracha|horcic|dashi|miso|gochujang|garam|kari|sladk\w* papri|wasabi|zazvor nakl|nakladan\w* zazvor|chilli vlock|arasidov\w* masl/],
  ['zel', 'Zelenina, ovoce a bylinky', /cibul|cesnek|zazvor|mrkev|mrkve|okurk|salat|zeli|paprik|rajc|citron|limet|koriandr|bazalk|mat[ay]\b|pazitk|porek|houb|shiitake|hriby|zampion|hliv|brambor|batat|avokad|mang|ananas|hrusk|jablk|chilli|spenat|cuket|redkev|redkv|edamame|hrasek|hrasku|klick|salotk|celer|kedlub|brokolic|pak choi|polnicek|rerich|rukol|kukuric|citronov\w* trav/],
  ['ryze', 'Rýže, nudle a mouka', /ryz[ei]|ryzov|nudl|mouk|strouhank|panko|skrob|udon|soba|ramen|tteok|papir/],
  ['sus', 'Sušené a konzervy', /nori|wakame|konzerv|bambus|arasid|smazen\w* cibulk/],
  ['ost', 'Ostatní', /./]
];
const SHOP_ORDER = [['asia', 'Asijský obchod'], ['market', 'Supermarket']];
/* asijský obchod: položky asijského regálu ve spíži; „v marketech“ v textu receptu má přednost */
const ASIA_RE = /rybi omack|ryb\w* omack|\bnori\b|ryzov\w* papir|bambusov|citronov\w* trav|ramen nudl|shiitake|thajsk\w* bazalk|sriracha|tteok/;
function shopOf(t) {
  const n = norm(t);
  if (/v market|z bezneho marketu|bezne v market/.test(n)) return 'market';
  if (DATA.pantry.buy.some(p => { const re = pantryRe(p); return re && re.test(n); }) || ASIA_RE.test(n)) return 'asia';
  return 'market';
}
const deptOf = t => { const n = norm(t); return DEPTS.find(d => d[2].test(n))[0]; };

/* --- slučování stejných surovin --- */
const Q_RE = /^(\d+(?:[.,]\d+)?|\d+\s*\/\s*\d+|\d*[½¼¾⅓⅔⅛])(?:\s+(\S+))?$/;
const UNIT_BASE = {g: ['g', 1], kg: ['g', 1000], ml: ['ml', 1], dl: ['ml', 100], l: ['ml', 1000], cm: ['cm', 1]};
function parseQty(q) {
  const m = Q_RE.exec(q.replace(/ /g, ' ').trim()); if (!m) return null;
  let v = m[1];
  const mix = /^(\d+)([½¼¾⅓⅔⅛])$/.exec(v);
  const num = mix ? +mix[1] + FRAC[mix[2]] : parseNum(v);
  if (!isFinite(num)) return null;
  const u = m[2] || '';
  if (UNIT_BASE[u]) return {n: num * UNIT_BASE[u][1], fam: UNIT_BASE[u][0], unit: UNIT_BASE[u][0]};
  if (u && UIDX[u] != null) return {n: num, fam: 'u' + UIDX[u], unit: u};
  if (!u) return {n: num, fam: '', unit: ''};
  return null;
}
/* klíč pro sloučení: bez závorek a variant, slova zkrácená o koncovku (cibulka = cibulky) */
const mergeKey = name => norm(name).replace(/\([^)]*\)/g, ' ').split(/[,;+]| nebo | na /)[0].trim().split(/\s+/)
  .map(w => w.length > 4 ? w.slice(0, Math.max(4, w.length - 2)) : w).join(' ');
function cartGroups() {
  const map = new Map();
  S.cart.forEach((c, i) => {
    const s = splitIng(c.t);
    /* „4 vejce natvrdo“: vejce jsou surovina, ne jednotka */
    const ve = /^(.+?)\s+vejce$/.exec(s.q);
    if (ve) { s.q = ve[1]; s.name = 'vejce ' + s.name; }
    const k = s.q ? 'q:' + mergeKey(s.name) : 't:' + norm(c.t).trim();
    if (!map.has(k)) map.set(k, {idx: [], parts: [], src: [], name: s.q ? s.name : c.t, t: c.t});
    const g = map.get(k);
    g.idx.push(i); g.parts.push(s.q); c.src.forEach(x => { if (g.src.indexOf(x) < 0) g.src.push(x); });
  });
  return Array.from(map.values()).map(g => {
    g.done = g.idx.every(i => S.cart[i].done);
    g.shop = shopOf(g.t); g.dept = deptOf(g.t);
    if (g.idx.length === 1) { g.label = S.cart[g.idx[0]].t; g.q = ''; return g; }
    /* sečíst zvlášť každou jednotku (g, ml, lžíce, lžičky, kusy…) */
    const fams = new Map(), raw = [];
    g.parts.forEach(q => {
      const v = parseQty(q);
      if (!v) { raw.push(q); return; }
      const f = fams.get(v.fam) || {n: 0, unit: v.unit}; f.n += v.n; fams.set(v.fam, f);
    });
    const out = [];
    fams.forEach((f, fam) => {
      let sum = f.n, unit = f.unit;
      if (unit === 'g' && sum >= 1000 && sum % 100 === 0) { sum /= 1000; unit = 'kg'; }
      if (unit === 'ml' && sum >= 1000 && sum % 100 === 0) { sum /= 1000; unit = 'l'; }
      const num = fmtNum(sum).replace('.', ',');
      out.push(!unit ? num + '×' : num + ' ' + (UIDX[unit] != null ? unitForm(num, unit) : unit));
    });
    g.q = out.concat(raw).join(' + ');
    g.label = g.q + ' ' + g.name;
    return g;
  });
}
function cartRow(g) {
  const ids = g.idx.join(','), t = g.idx.length > 1 ? '<b>' + cz(g.q) + '</b> ' + cz(g.name) : cz(g.label);
  return '<li class="crow"><button class="tick" data-cart="' + ids + '" aria-pressed="' + g.done + '"><span class="chk">' + ico('check') + '</span>' +
    '<span class="t">' + t + (g.src.length ? '<small>' + cz(g.src.join(', ')) + '</small>' : '') + '</span></button>' +
    '<button class="ib" data-cartdel="' + ids + '" aria-label="Smazat ' + esc(stripTags(g.label)) + '">' + ico('close') + '</button></li>';
}
/* otevřené položky: obchod → oddělení */
function cartTree(groups) {
  return SHOP_ORDER.map(([sk, sn]) => {
    const inShop = groups.filter(g => g.shop === sk);
    return {key: sk, name: sn, n: inShop.length,
      depts: DEPTS.map(d => ({key: d[0], name: d[1], items: inShop.filter(g => g.dept === d[0])})).filter(d => d.items.length)};
  }).filter(s => s.n);
}
function renderCart() {
  const groups = cartGroups(), open = groups.filter(g => !g.done), done = groups.filter(g => g.done);
  $('#cart-dek').textContent = open.length ? open.length + ' ' + plural(open.length, 'položka', 'položky', 'položek') + ' k nákupu' : 'Seznam je prázdný';
  $('#cart').innerHTML =
    '<form class="addrow" id="cart-form"><label class="sr" for="cart-new">Přidat položku</label>' +
      '<input id="cart-new" placeholder="Přidat položku" enterkeyhint="done" autocomplete="off">' +
      '<button class="ib line" aria-label="Přidat">' + ico('plus') + '</button></form>' +
    (S.cart.length ? '<div class="tools"><button class="link" id="cart-share">' + ico('share') + 'Sdílet</button>' +
      (done.length ? '<button class="link" id="cart-clear-done">Smazat odškrtnuté</button>' : '') +
      '<button class="link" id="cart-clear">Vyprázdnit</button></div>' : '') +
    (open.length ? cartTree(open).map(sh => '<section class="shop" aria-labelledby="shop-' + sh.key + '"><h2 class="subh disp" id="shop-' + sh.key + '">' + sh.name + '<span>' + sh.n + '</span></h2>' +
        sh.depts.map(d => '<h3 class="dept">' + d.name + '</h3><ul class="clist">' + d.items.map(cartRow).join('') + '</ul>').join('') + '</section>').join('')
      : '<div class="empty">' + emptyImg('cart') + '<b>Nic k nákupu</b><p>V receptu klepni na tašku a vyber, co dokoupit. Nebo přidej položku ručně nahoře.</p>' +
        '<button class="btn ghost" data-goto="home">Vybrat recept</button></div>') +
    (done.length ? '<h2 class="subh disp">V košíku<span>' + done.length + '</span></h2><ul class="clist">' + done.map(cartRow).join('') + '</ul>' : '');
}
/* čistý text pro Zprávy, WhatsApp nebo Poznámky: obchod → oddělení → položky, bez receptů */
function cartText() {
  const open = cartGroups().filter(g => !g.done);
  const plain = t => stripTags(cz(t)).replace(/\s+/g, ' ').trim();
  return 'Nákup – ' + open.length + ' ' + plural(open.length, 'položka', 'položky', 'položek') + '\n' +
    cartTree(open).map(sh => '\n' + sh.name.toUpperCase() + '\n' +
      sh.depts.map(d => d.name + ':\n' + d.items.map(g => '– ' + plain(g.label)).join('\n')).join('\n')).join('\n') + '\n';
}
function badge() {
  const n = cartGroups().filter(g => !g.done).length, d = $('#cart-badge');
  d.hidden = !n; d.textContent = n > 99 ? '99' : n;
}

/* =================== plán =================== */
function renderPlan() {
  const any = Object.keys(S.plan).some(d => byId[S.plan[d]]);
  $('#plan').innerHTML = '<ul class="days">' + DAYS.map((d, i) => {
    const r = byId[S.plan[i]];
    return '<li class="day"' + (r ? ' data-sec="' + r.sec + '"' : '') + '><button class="pick" data-day="' + i + '">' +
      '<span class="dn disp">' + d + '</span>' +
      (r ? '<span class="dish"><span class="ph"><img src="' + esc(thumbOf(r)) + '" alt="" loading="lazy"></span><span>' + cz(r.name) + '<small>' + cz(r.time) + '</small></span></span>'
         : '<span class="dish none">Přidat recept</span>') + '</button>' +
      (r ? '<button class="ib" data-dayclr="' + i + '" aria-label="Odebrat ' + esc(r.name) + ' z plánu">' + ico('close') + '</button>' : '') + '</li>';
  }).join('') + '</ul>' +
  (any ? '<div class="tools"><button class="btn ink" id="plan-tocart">' + ico('bag') + 'Suroviny týdne na nákup</button>' +
    '<button class="link" id="plan-clear">Vymazat plán</button></div>' : '') +
  timingHTML();
}

/* =================== rozvrh podle času podávání =================== */
/* Jen z údajů v datech: celková doba receptu a čekání výslovně uvedená v postupu. */
const WAIT_RE = /(\d+(?:[.,]\d+)?)(?:\s*[–-]\s*(\d+(?:[.,]\d+)?))?\s*(hodin\w*|hod\b|minut\w*|min\b|dn[yíů]\w*|den)/i;
function waitsOf(r) {
  const out = [];
  if (!/\+/.test(r.time)) return out;
  r.steps.forEach((st, i) => {
    if (!/marin|mraz|zmraz|nech|odpoč/i.test(st)) return;
    const m = WAIT_RE.exec(st); if (!m) return;
    const mult = /^d/i.test(m[3]) ? 1440 : /^h/i.test(m[3]) ? 60 : 1;
    const a = parseNum(m[1]) * mult, b = m[2] ? parseNum(m[2]) * mult : a;
    if (Math.max(a, b) < 60) return;
    const what = /marin/i.test(st) ? 'marinování' : /mraz/i.test(st) ? 'zamrazit' : 'nechat odpočinout';
    out.push({step: i + 1, min: Math.min(a, b), max: Math.max(a, b), what: what, span: stripTags(cz(m[0])).replace(/\s+/g, '\u00a0').replace(/–/g, '\u2060–\u2060')});
  });
  return out;
}
const aheadHints = r => r.steps.map((st, i) => /přes noc|den předem/i.test(st) ? i + 1 : 0).filter(Boolean);
function hm(m) {
  const d = Math.floor(m / 1440), x = ((m % 1440) + 1440) % 1440;
  return {d: d, t: Math.floor(x / 60) + ':' + String(x % 60).padStart(2, '0')};
}
function dayWord(d) { return d === 0 ? '' : d === -1 ? 'den předem' : (-d) + ' ' + plural(-d, 'den', 'dny', 'dní') + ' předem'; }
function timeline(at, ids) {
  const [h, mi] = at.split(':').map(Number), T = h * 60 + mi;
  const ev = [], hints = [];
  ids.forEach(id => {
    const r = byId[id]; if (!r) return;
    const total = minutesOf(r); if (total >= 999) return;
    const waits = waitsOf(r);
    const firstAfter = waits.length ? waits[waits.length - 1].step + 1 : 1;
    waits.forEach(w => ev.push({at: T - total - w.max, latest: T - total - w.min, r: r,
      text: (w.step > 1 ? 'Kroky 1–' + w.step : 'Krok 1') + ', ' + w.what + ' ' + w.span, days: w.min >= 1440}));
    ev.push({at: T - total, r: r, text: (waits.length ? 'Pokračuj krokem ' + firstAfter : 'Začni vařit') + ' (' + stripTags(cz(r.time.split('+')[0].split('(')[0].trim())) + ')'});
    aheadHints(r).forEach(n => hints.push({r: r, step: n}));
  });
  ev.sort((a, b) => a.at - b.at);
  return {ev: ev, hints: hints, T: T};
}
function timingHTML() {
  const planned = [];
  Object.keys(S.plan).sort().forEach(d => { const id = S.plan[d]; if (byId[id] && planned.indexOf(id) < 0) planned.push(id); });
  const tm = S.timing, at = /^\d{1,2}:\d{2}$/.test(tm.at || '') ? tm.at : '18:30';
  const ids = (Array.isArray(tm.ids) ? tm.ids : []).filter(id => byId[id]);
  const choices = planned.concat(ids.filter(id => planned.indexOf(id) < 0));
  const tl = timeline(at, ids);
  return '<section class="timing" aria-labelledby="h-timing"><h2 class="subh disp" id="h-timing">Na kdy</h2>' +
    '<p class="small tm-lede">Vyber jídla a čas podávání. Rozvrh počítá s\u00a0celkovou dobou receptu a\u00a0s\u00a0čekáním, které je v\u00a0postupu.</p>' +
    '<div class="tm-at"><label for="tm-at">Podávat v</label><input type="time" id="tm-at" value="' + at + '" step="300"></div>' +
    '<div class="tm-pick" role="group" aria-label="Jídla do rozvrhu">' +
      choices.map(id => '<button class="tg" data-tmr="' + id + '" aria-pressed="' + (ids.indexOf(id) >= 0) + '">' + cz(byId[id].name) + '</button>').join('') +
      '<button class="tg out" id="tm-add">' + ico('plus') + 'Jiný recept</button></div>' +
    (ids.length ? '<ol class="tl">' + tl.ev.map(e => {
        const a = hm(e.at), l = e.latest != null ? hm(e.latest) : null;
        const when = e.days ? '<b class="disp dw">' + dayWord(l.d) + '</b><span>nejpozději</span>'
          : '<b class="disp">' + a.t + '</b><span>' + (dayWord(a.d) || (l ? 'nejdřív' : '')) + '</span>';
        return '<li data-sec="' + e.r.sec + '"><span class="tw">' + when + '</span><span class="tt">' + cz(e.text) +
          (l && !e.days ? '<small>nejpozději ' + l.t + (l.d ? ' (' + dayWord(l.d) + ')' : '') + '</small>' : '') +
          '<small class="rn">' + cz(e.r.name) + '</small></span></li>';
      }).join('') +
      '<li class="serve"><span class="tw"><b class="disp">' + at + '</b><span></span></span><span class="tt">Podávej</span></li></ol>' +
      (tl.hints.length ? '<p class="tm-hint"><b>Jde to připravit dřív:</b> ' + tl.hints.map(h => cz(h.r.name) + ', krok ' + h.step).join('; ') + ' (v\u00a0postupu je „přes noc“ nebo „den předem“).</p>' : '')
      : '<p class="small tm-empty">Zatím žádné jídlo. Klepni na recept z\u00a0plánu nebo přidej jiný.</p>') +
    '</section>';
}

/* =================== spíž =================== */
function renderPantry() {
  const have = DATA.pantry.have, buy = DATA.pantry.buy;
  const row = t => {
    const [a, b] = t.split('—');
    return '<li><button class="tick" data-pantry="' + esc(pantryKey(t)) + '" aria-pressed="' + pantryHas(t) + '"><span class="chk">' + ico('check') + '</span>' +
      '<span class="t"><b>' + cz(a.trim()) + '</b>' + (b ? '<small>' + cz(b.trim()) + '</small>' : '') + '</span></button></li>';
  };
  const n = buy.filter(pantryHas).length;
  $('#pantry-n').textContent = (n + have.filter(pantryHas).length) + ' z ' + (buy.length + have.length);
  $('#pantry').innerHTML = '<p class="lede p-lede">' + cz(DATA.pantry.lede) + '</p>' +
    '<h2 class="subh disp">Asijský regál<span>' + n + ' z ' + buy.length + ' doma</span></h2><ul class="clist">' + buy.map(row).join('') + '</ul>' +
    '<h2 class="subh disp">Základ, který mívám doma</h2><ul class="clist">' + have.map(row).join('') + '</ul>' +
    glossList();
}

/* =================== slovníček a náhrady =================== */
/* Obsah je v data.json (glossary) i se zdroji; tady se jen páruje se surovinami receptů. */
const GLOSS = () => DATA.glossary || [];
const glossRe = g => g._re || (g._re = new RegExp(g.match));
const glossFor = r => GLOSS().filter(g => r.ing.some(t => glossRe(g).test(norm(t))));
const glossThumb = g => g.img ? g.img.replace(/^img\/g\//, 'img/g/t/') : '';
const emptyImg = k => (DATA.emptyImg || {})[k] ? '<img class="e-ph" src="' + esc(DATA.emptyImg[k]) + '" alt="" loading="lazy" decoding="async">' : '';
const glossUses = g => R.filter(r => r.ing.some(t => glossRe(g).test(norm(t))));
function glossRow(r) {
  const gs = glossFor(r);
  if (!gs.length) return '';
  return '<div class="gloss-row"><h3 class="small">Co to je a čím nahradit</h3><div class="gl-chips">' +
    gs.map(g => '<button class="tg gl-tg" data-gl="' + g.key + '">' + (g.img ? '<img src="' + esc(glossThumb(g)) + '" alt="" loading="lazy" decoding="async">' : '') + cz(g.name.split('(')[0].trim()) + '</button>').join('') + '</div></div>';
}
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return u; } };
const srcHTML = list => list && list.length ? '<small class="gl-src">Zdroj: ' + list.map(u => '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(host(u)) + '</a>').join(', ') + '</small>' : '';
function glossSheet(key) {
  const g = GLOSS().find(x => x.key === key); if (!g) return;
  const src = g.src || {}, uses = glossUses(g);
  const pl = DATA.pantry.buy.concat(DATA.pantry.have).find(t => glossRe(g).test(norm(t)));
  const inMarket = R.some(r => r.ing.some(t => glossRe(g).test(norm(t)) && /v market|z bezneho marketu/.test(norm(t))));
  const shop = shopOf(g.name.split('(')[0]) === 'asia' ? 'asijský obchod' : 'supermarket';
  sheet(g.name,
    '<div class="gl">' +
    (g.img ? '<figure class="gl-ph"><img src="' + esc(g.img) + '" alt="" decoding="async" width="1200" height="797"><figcaption>Ilustrační snímek, skutečný výrobek vypadá jinak</figcaption></figure>' : '') +
    '<section><h3>Co to je</h3><p>' + cz(g.what) + '</p>' + srcHTML(src.what) + '</section>' +
    '<section><h3>Čím nahradit</h3>' + (g.sub ? '<p>' + cz(g.sub) + '</p>' + srcHTML(src.sub) : '<p class="mute">Ověřenou náhradu zdroje neuvádějí. Pokud ji recept zmiňuje, najdeš ji přímo u suroviny.</p>') + '</section>' +
    '<section><h3>Skladování</h3>' + (g.keep ? '<p>' + cz(g.keep) + '</p>' + srcHTML(src.keep) : '<p class="mute">Zdroje skladování neuvádějí.</p>') + '</section>' +
    '<section><h3>Kde koupit</h3><p>Na nákupním seznamu v\u00a0sekci ' + shop + '.' + (inMarket ? ' Podle receptu bývá i v\u00a0běžném marketu.' : '') + '</p></section>' +
    '<section><h3>V kuchařce</h3><p>' + (uses.length ? 'V\u00a0' + uses.length + ' ' + plural(uses.length, 'receptu', 'receptech', 'receptech') + ': ' + uses.slice(0, 6).map(r => cz(r.name)).join(', ') + (uses.length > 6 ? ' a další' : '') + '.' : 'Zatím v žádném receptu.') + '</p></section>' +
    (pl ? '<ul class="clist gl-have"><li><button class="tick" data-pantry="' + esc(pantryKey(pl)) + '" aria-pressed="' + pantryHas(pl) + '"><span class="chk">' + ico('check') + '</span><span class="t"><b>Mám doma</b><small>' + cz(pl.split('—')[0].trim()) + '</small></span></button></li></ul>' : '') +
    '</div>');
}
function glossList() {
  const gs = GLOSS().slice().sort((a, b) => a.name.localeCompare(b.name, 'cs'));
  if (!gs.length) return '';
  return '<h2 class="subh disp" id="h-gloss">Slovníček<span>' + gs.length + '</span></h2>' +
    '<p class="small gl-note">' + cz(DATA.glossaryNote || '') + (DATA.photoNote ? ' ' + cz(DATA.photoNote) : '') + '</p>' +
    '<ul class="opts gl-list" aria-labelledby="h-gloss">' + gs.map(g =>
      '<li><button class="opt" data-gl="' + g.key + '">' + (g.img ? '<span class="ph"><img src="' + esc(glossThumb(g)) + '" alt="" loading="lazy" decoding="async"></span>' : '') + '<span class="t">' + cz(g.name) + '<small>' + cz(g.what.split(/[;–]/)[0].replace(/\.$/, '').trim()) + '</small></span>' + ico('next') + '</button></li>').join('') + '</ul>';
}

/* =================== nastavení =================== */
function renderSettings() {
  const ids = Object.keys(S.cooked).filter(k => S.cooked[k] && S.cooked[k].n);
  const total = ids.reduce((a, k) => a + S.cooked[k].n, 0);
  const favs = Object.keys(S.fav).filter(k => S.fav[k]).length;
  const th = S.prefs.theme;
  $('#settings').innerHTML =
    '<header class="s-head"><button class="ib line" data-setclose aria-label="Zpět">' + ico('back') + '</button><h1 class="disp" id="h-set">Nastavení</h1></header>' +
    '<dl class="stats"><div><dt>uvařeno</dt><dd class="disp">' + total + '×</dd></div><div><dt>různých receptů</dt><dd class="disp">' + ids.length + '</dd></div>' +
      '<div><dt>oblíbených</dt><dd class="disp">' + favs + '</dd></div></dl>' +
    journalList() +
    '<h2 class="subh disp">Vzhled</h2>' +
    '<div class="seg" role="radiogroup" aria-label="Vzhled">' + [['auto','Podle systému'],['light','Světlý'],['dark','Tmavý']].map(([k, l]) =>
      '<button role="radio" data-themeset="' + k + '" aria-checked="' + (th === k) + '">' + l + '</button>').join('') + '</div>' +
    '<ul class="opts">' +
      '<li><button class="opt" role="switch" id="set-wake" aria-checked="' + !!S.prefs.wake + '"><span class="t">Nechat displej svítit při vaření</span><span class="sw"></span></button></li>' +
      '<li><button class="opt" id="set-offline"><span class="t">Fotky pro offline<small id="offline-v">Zjišťuji…</small></span>' + ico('next') + '</button></li></ul>' +
    '<h2 class="subh disp">Moje data</h2><ul class="opts">' +
      '<li><button class="opt" id="set-export"><span class="t">Zálohovat do souboru<small>Oblíbené, deník, nákup, plán, spíž i vlastní fotky</small></span>' + ico('next') + '</button></li>' +
      '<li><button class="opt" id="set-import"><span class="t">Obnovit ze zálohy</span>' + ico('next') + '</button></li>' +
      '<li><button class="opt danger" id="set-reset"><span class="t">Smazat všechna moje data</span>' + ico('trash') + '</button></li></ul>' +
    '<h2 class="subh disp">Pomoc</h2><ul class="opts">' +
      '<li><button class="opt" data-tour><span class="t">Prohlídka aplikace</span>' + ico('next') + '</button></li>' +
      '<li><button class="opt" id="set-info"><span class="t">Co aplikace umí</span>' + ico('next') + '</button></li>' +
      '<li><button class="opt" id="set-install"><span class="t">Přidat na plochu iPhonu</span>' + ico('next') + '</button></li></ul>' +
    '<p class="small s-foot">Všechno zůstává jen v tomhle telefonu. Nic se nikam neodesílá.</p>';
  offlineStatus();
}
function journalList() {
  const rows = Object.keys(S.cooked).filter(k => byId[k] && S.cooked[k] && (S.cooked[k].n || S.cooked[k].rate || S.cooked[k].note))
    .sort((a, b) => lastTime(S.cooked[b]) - lastTime(S.cooked[a]) || (S.cooked[b].n || 0) - (S.cooked[a].n || 0));
  if (!rows.length) return '<h2 class="subh disp">Deník</h2><div class="empty e-small">' + emptyImg('journal') +
    '<b>Zatím prázdný</b><p>V receptu klepni na Uvařeno dnes nebo dej hvězdičky. Tady pak uvidíš, co a kdy jsi vařil.</p></div>';
  return '<h2 class="subh disp" id="h-jour">Deník<span>' + rows.length + '</span></h2><ul class="jour" aria-labelledby="h-jour">' + rows.map(id => {
    const r = byId[id], c = S.cooked[id], rate = c.rate || 0;
    return '<li data-sec="' + r.sec + '"><a href="#' + id + '" data-open="' + id + '"><span class="ph"><img src="' + esc(thumbOf(r)) + '" alt="" loading="lazy"></span>' +
      '<span class="t"><b class="disp">' + cz(r.name) + '</b>' +
      '<small>' + (c.n ? c.n + '× · ' + esc(c.last || '').replace(/ /g, '\u00a0') : 'neuvařeno') +
        (rate ? ' · <span class="jr" aria-label="hodnocení ' + rate + ' z 5">' + '★'.repeat(rate) + '</span>' : '') + '</small>' +
      (c.note ? '<q>' + esc(c.note.length > 90 ? c.note.slice(0, 88).trim() + '…' : c.note) + '</q>' : '') + '</span></a></li>';
  }).join('') + '</ul>';
}
function imgUrls() {
  return R.filter(r => r.img).map(r => r.img).concat(R.filter(r => r.img).map(r => r.img.replace(/^img\//, 'img/t/')),(DATA.sections || []).map(s => s.hero).filter(Boolean), DATA.cover ? [DATA.cover] : [],
    GLOSS().filter(g => g.img).map(g => g.img), GLOSS().filter(g => g.img).map(glossThumb), Object.values(DATA.emptyImg || {}));
}
async function offlineStatus() {
  const el = $('#offline-v'); if (!el) return;
  if (!('caches' in window)) { el.textContent = 'Tenhle prohlížeč offline neumí'; return; }
  const urls = imgUrls();
  let n = 0;
  for (const u of urls) if (await caches.match(u)) n++;
  el.textContent = n >= urls.length ? 'Všech ' + urls.length + ' fotek je v telefonu' : n + ' z ' + urls.length + ' fotek v telefonu · klepni pro stažení';
}
async function downloadPhotos() {
  if (!('caches' in window)) return toast('Tenhle prohlížeč to neumí');
  const urls = imgUrls(), c = await caches.open('kucharka-img-v1'), el = $('#offline-v');
  let n = 0;
  for (const u of urls) {
    if (!(await caches.match(u))) { try { await c.add(u); } catch (e) {} }
    n++; if (el) el.textContent = 'Stahuji… ' + Math.round(n / urls.length * 100) + ' %';
  }
  offlineStatus(); toast('Fotky jsou v telefonu');
}
function openSettings() { pushLayer('settings'); renderSettings(); $('#settings').hidden = false; $('#settings').scrollTop = 0; syncOverlay(); }
function hideSettings() { $('#settings').hidden = true; syncOverlay(); }

function applyTheme() {
  const t = S.prefs.theme;
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('meta[name=theme-color]').content = dark ? '#12110F' : '#F6F4EF';
  $$('[data-themetoggle]').forEach(b => b.setAttribute('aria-label', dark ? 'Přepnout na světlý režim' : 'Přepnout na tmavý režim'));
}
/* rychlý přepínač v hlavičce: světlo se rozlije od tlačítka */
function toggleTheme(btn) {
  const dark = document.documentElement.dataset.theme === 'dark';
  S.prefs.theme = dark ? 'light' : 'dark'; save();
  const run = () => { applyTheme(); if (!$('#settings').hidden) renderSettings(); };
  if (!document.startViewTransition || reduced()) return run();
  const b = btn.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
  const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const root = document.documentElement;
  root.classList.add('vt-theme');
  const vt = document.startViewTransition(run);
  vt.ready.then(() => root.animate({clipPath: ['circle(0px at ' + x + 'px ' + y + 'px)', 'circle(' + r + 'px at ' + x + 'px ' + y + 'px)']},
    {duration: 560, easing: 'cubic-bezier(.32,.72,0,1)', pseudoElement: '::view-transition-new(root)'})).catch(() => {});
  vt.finished.finally(() => root.classList.remove('vt-theme'));
}

/* =================== zálohy =================== */
async function exportData() {
  saveNow();
  const photos = await IDB.all();
  const blob = new Blob([JSON.stringify({v: 2, app: 'kucharka', date: new Date().toISOString(), state: S, photos: photos})], {type: 'application/json'});
  const name = 'kucharka-zaloha-' + new Date().toISOString().slice(0, 10) + '.json';
  try {
    const file = new File([blob], name, {type: 'application/json'});
    if (navigator.canShare && navigator.canShare({files: [file]})) { await navigator.share({files: [file], title: 'Záloha kuchařky'}); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Záloha uložena');
}
/* záloha v1 (stará verze: {v:1, state, photos}) i v2 ({v:2, app, date, state, photos}) */
function backupSummary(st) {
  const cnt = o => Object.keys(o || {}).filter(k => o[k]).length;
  const cooked = Object.keys(st.cooked || {}).filter(k => st.cooked[k] && st.cooked[k].n);
  return [
    [cnt(st.fav), 'oblíbený recept', 'oblíbené recepty', 'oblíbených receptů'],
    [cooked.length, 'recept v deníku', 'recepty v deníku', 'receptů v deníku'],
    [Array.isArray(st.cart) ? st.cart.length : 0, 'položka nákupu', 'položky nákupu', 'položek nákupu'],
    [cnt(st.plan), 'den v plánu', 'dny v plánu', 'dní v plánu'],
    [cnt(st.pantry), 'surovina ve spíži', 'suroviny ve spíži', 'surovin ve spíži']
  ].filter(x => x[0]).map(x => x[0] + '\u00a0' + plural(x[0], x[1], x[2], x[3]));
}
let pendingBackup = null;
function importData() {
  const i = $('#backup-in'); i.value = '';
  i.onchange = () => {
    const f = i.files[0]; if (!f) return;
    const fr = new FileReader();
    fr.onload = () => {
      let d;
      try { d = JSON.parse(fr.result); } catch (e) { d = null; }
      if (!d || !d.state || typeof d.state !== 'object' || Array.isArray(d.state)) { toast('Tohle není záloha kuchařky'); return; }
      const photos = {};
      if (d.photos && typeof d.photos === 'object') Object.keys(d.photos).forEach(k => {
        if (byId[k] && typeof d.photos[k] === 'string' && /^data:image\//.test(d.photos[k])) photos[k] = d.photos[k];
      });
      pendingBackup = {state: d.state, photos: photos};
      const sum = backupSummary(d.state), np = Object.keys(photos).length;
      const when = d.date && !isNaN(Date.parse(d.date)) ? new Date(d.date).toLocaleDateString('cs-CZ') : '';
      sheet('Obnovit ze zálohy',
        '<p class="sh-lede">' + (when ? 'Záloha z\u00a0' + when.replace(/ /g, '\u00a0') + '. ' : '') + 'Obsahuje:</p>' +
        '<ul class="bk-sum">' + (sum.length ? sum.map(t => '<li>' + t + '</li>').join('') : '<li>žádná uložená data</li>') +
          (np ? '<li>' + np + '\u00a0' + plural(np, 'vlastní fotka', 'vlastní fotky', 'vlastních fotek') + '</li>' : '') + '</ul>' +
        '<p class="sh-lede">Oblíbené, deník, nákup, plán, spíž a nastavení v\u00a0tomto telefonu se nahradí zálohou. Vlastní fotky se doplní, žádná se nesmaže.</p>' +
        '<div class="sh-act"><button class="btn ink" id="bk-go">Nahradit data zálohou</button><button class="btn ghost" data-close>Zrušit</button></div>');
    };
    fr.readAsText(f);
  };
  i.click();
}
function applyBackup() {
  const b = pendingBackup; pendingBackup = null; if (!b) return;
  S = migrate(JSON.parse(JSON.stringify(b.state))); saveNow();
  Object.keys(b.photos).forEach(k => { PHOTOS[k] = b.photos[k]; IDB.put(k, b.photos[k]); });
  closeSheet();
  applyTheme(); renderAll(); renderSettings(); toast('Záloha obnovena');
}

/* =================== fotky =================== */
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
        PHOTOS[id] = url; IDB.put(id, url);
        const di = $('#d-img'); if (di && curDetail === id) di.src = url;
        $$('img[data-vt="' + id + '"]').forEach(x => x.src = url);
        toast('Fotka uložena');
      };
      im.src = fr.result;
    };
    fr.readAsDataURL(f);
  };
  inp.click();
}

/* =================== spodní listy =================== */
let sheetT = 0;
function sheet(title, html) {
  const box = $('#sheet-box'), sh = $('#sheet');
  clearTimeout(sheetT); sh.classList.remove('out'); resetDrag();
  box.innerHTML = '<div class="sh-top" data-grab><div class="grab" aria-hidden="true"></div>' +
    '<h2 class="disp" id="sheet-h">' + esc(title) + '</h2>' +
    '<button class="ib sh-x" data-close aria-label="Zavřít">' + ico('close') + '</button></div>' + html;
  if (!sh.classList.contains('on')) pushLayer('sheet');
  sh.classList.add('on');
  box.scrollTop = 0;
  setTimeout(() => { const f = box.querySelector('input:not([type=checkbox]),button:not(.grab)'); if (f && f.tagName === 'INPUT') return; box.focus && box.setAttribute('tabindex', '-1'); box.focus({preventScroll: true}); }, 50);
}
/* zavření s animací dolů (tlačítko, pozadí, systémové zpět i tažení) */
function hideSheet() {
  const sh = $('#sheet');
  const done = () => { sh.classList.remove('on', 'out'); $('#sheet-box').innerHTML = ''; resetDrag(); };
  if (reduced()) return done();
  sh.classList.add('out'); clearTimeout(sheetT); sheetT = setTimeout(done, 260);
}
function resetDrag() {
  const box = $('#sheet-box'), bg = $('#sheet .bg');
  box.style.transform = box.style.transition = bg.style.opacity = bg.style.transition = '';
}
/* tažení prstem dolů: za úchyt kdykoli, za obsah když je odscrollovaný nahoru */
(function sheetDrag() {
  const box = $('#sheet-box'), bg = $('#sheet .bg');
  let y0 = 0, dy = 0, t0 = 0, state = 0, grab = false, lastY = 0, lastT = 0, vel = 0;
  const start = (y, target) => {
    if (!$('#sheet').classList.contains('on') || $('#sheet').classList.contains('out')) return;
    if (target.closest('input,textarea,select')) return;
    grab = !!target.closest('[data-grab]');
    if (!grab && box.scrollTop > 0) return;
    y0 = lastY = y; t0 = lastT = Date.now(); dy = 0; vel = 0; state = 1;
  };
  const move = (y, ev) => {
    if (!state) return;
    const d = y - y0;
    if (state === 1) {
      if (d > 6 && (grab || box.scrollTop <= 0)) { state = 2; box.style.transition = 'none'; bg.style.transition = 'none'; }
      else if (d < -6) { state = 0; return; }
      else return;
    }
    const now = Date.now(); vel = (y - lastY) / Math.max(1, now - lastT); lastY = y; lastT = now;
    dy = Math.max(0, d);
    if (ev.cancelable) ev.preventDefault();
    box.style.transform = 'translateY(' + dy + 'px)';
    bg.style.opacity = String(1 - Math.min(dy / box.offsetHeight, 1) * .85);
  };
  const end = () => {
    if (state !== 2) { state = 0; return; }
    state = 0;
    const h = box.offsetHeight;
    box.style.transition = 'transform .26s cubic-bezier(.32,.72,0,1)'; bg.style.transition = 'opacity .26s';
    if (dy > Math.min(120, h * .25) || vel > .5) {
      box.style.transform = 'translateY(' + h + 'px)'; bg.style.opacity = '0';
      clearTimeout(sheetT);
      sheetT = setTimeout(() => {
        /* vrstvu zavřít bez další animace */
        const i = layers.lastIndexOf('sheet');
        $('#sheet').classList.remove('on'); $('#sheet-box').innerHTML = ''; resetDrag();
        if (i === layers.length - 1) { layers.pop(); try { history.back(); } catch (e) {} skipPop++; }
        else if (i >= 0) layers.splice(i, 1);
      }, 250);
    } else { box.style.transform = ''; bg.style.opacity = ''; setTimeout(resetDrag, 280); }
  };
  box.addEventListener('touchstart', e => { if (e.touches.length === 1) start(e.touches[0].clientY, e.target); }, {passive: true});
  box.addEventListener('touchmove', e => { if (e.touches.length === 1) move(e.touches[0].clientY, e); }, {passive: false});
  box.addEventListener('touchend', end); box.addEventListener('touchcancel', end);
  /* myš: jen za úchyt */
  box.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse' || !e.target.closest('[data-grab]') || e.target.closest('button')) return;
    start(e.clientY, e.target);
    const mm = ev => move(ev.clientY, ev), mu = () => { removeEventListener('pointermove', mm); removeEventListener('pointerup', mu); end(); };
    addEventListener('pointermove', mm); addEventListener('pointerup', mu);
  });
})();
const closeSheet = () => closeLayer('sheet');

function addCartSheet(id) {
  const r = byId[id], ratio = ratioOf(r);
  const rows = r.ing.map((t, i) => {
    if (isHead(t)) return '';
    const owned = ownedLine(t), water = isWater(t);
    return '<label class="opt"><input type="checkbox" data-ci="' + i + '"' + (owned || water ? '' : ' checked') + '>' +
      '<span class="t">' + ingHTML(t, ratio) + (owned ? '<small>máš ve spíži</small>' : water ? '<small>voda z kohoutku</small>' : '') + '</span></label>';
  }).join('');
  sheet('Na nákup', '<p class="sh-lede small">' + cz(r.name) + (baseServ(r) ? ' · ' + servOf(r) + ' ' + plural(servOf(r), 'porce', 'porce', 'porcí') : '') + '</p>' + rows +
    '<div class="foot" data-sec="' + r.sec + '"><button class="btn wide" id="do-addcart">Přidat vybrané</button></div>');
  $('#do-addcart').onclick = () => {
    const picks = $$('#sheet-box [data-ci]').filter(c => c.checked).map(c => scaleText(r.ing[+c.dataset.ci], ratio));
    closeSheet();
    if (!picks.length) return;
    cartAdd(picks, r.name);
    toast(picks.length + ' ' + plural(picks.length, 'položka', 'položky', 'položek') + ' na nákupu');
  };
}
function planSheet(id) {
  sheet('Zařadit do týdne', DAYS.map((d, i) => {
    const cur = byId[S.plan[i]];
    return '<button class="opt" data-setday="' + i + '"><span class="t">' + d + (cur ? '<small>teď: ' + cz(cur.name) + '</small>' : '') + '</span>' + ico('plus') + '</button>';
  }).join(''));
  $$('#sheet-box [data-setday]').forEach(b => b.onclick = () => {
    S.plan[b.dataset.setday] = id; save(); closeSheet(); toast(DAYS[b.dataset.setday] + ': ' + byId[id].name);
  });
}
function dayPicker(day) {
  recipePicker(DAYS[day], id => { S.plan[day] = id; save(); renderPlan(); });
}
function recipePicker(title, onPick) {
  sheet(title, '<div class="sh-search">' + ico('search') + '<input id="pick-q" placeholder="Hledat recept" aria-label="Hledat recept" autocomplete="off"></div><div id="pick-list"></div>');
  const draw = q => {
    const nq = norm(q || '');
    $('#pick-list').innerHTML = R.filter(r => !nq || norm(r.name + ' ' + r.sub).indexOf(nq) >= 0)
      .map(r => '<button class="opt pickr" data-pick="' + r.id + '" data-sec="' + r.sec + '"><span class="ph"><img src="' + esc(thumbOf(r)) + '" alt="" loading="lazy"></span>' +
        '<span class="t"><b class="disp">' + cz(r.name) + '</b><small>' + SEC[r.sec].name + ' · ' + cz(r.time) + '</small></span></button>').join('');
  };
  draw('');
  $('#pick-q').oninput = e => draw(e.target.value);
  $('#pick-list').onclick = e => {
    const b = e.target.closest('[data-pick]'); if (!b) return;
    closeSheet(); onPick(b.dataset.pick);
  };
}
function cookIngsSheet() {
  const r = byId[curCook];
  sheet('Suroviny', '<ul class="ings in-sheet" id="d-ings" data-sec="' + r.sec + '">' + ingRows(r) + '</ul>');
}

const GUIDE = [
  ['Hledání a filtry', 'Pole pod titulní fotkou hledá v názvech, popisech i surovinách, diakritiku psát nemusíš. Kostka vedle vybere recept za tebe. Karusel Kuchyně a filtry u Všech receptů zúží výběr (do 30 minut, snadné, oblíbené, mám doma).'],
  ['Ovládání', 'Dole přepínáš Recepty, Nákup, Plán a Spíž; klepnutím na právě otevřený panel se vrátíš nahoru. Spodní panely zavřeš tažením dolů, křížkem nebo klepnutím mimo. Měsíc nebo slunce vpravo nahoře přepíná tmavý a světlý režim.'],
  ['Přepočet porcí', 'V receptu nastavíš počet porcí a všechna množství se přepočítají, i na nákupním seznamu.'],
  ['Vaření krok za krokem', 'Jeden krok přes celou obrazovku. Klepni vpravo pro další krok, vlevo pro předchozí, nebo přejeď prstem. Displej nezhasne a appka si pamatuje, kde jsi skončil.'],
  ['Časovače', 'Každý čas v postupu je tlačítko. Odpočet běží i po zhasnutí displeje a ukáže se dole na každé obrazovce.'],
  ['Nákup', 'Suroviny z receptu přidáš na nákup jedním klepnutím, co máš ve spíži, se předem odškrtne. Seznam se dělí na asijský obchod a supermarket a dál podle oddělení, stejné suroviny z více receptů se sečtou. Sdílet ho můžeš jako čistý text.'],
  ['Plán a načasování', 'Plán přiřadí recepty ke dnům v týdnu. V sekci Na kdy zadáš čas podávání a appka spočítá, kdy začít, včetně marinování nebo mražení z postupu.'],
  ['Spíž a slovníček', 'Ve spíži si odškrtneš, co máš doma. Slovníček vysvětlí neznámé suroviny, jak je skladovat a čím je nahradit, vždy s odkazem na zdroj. Z receptu se do něj dostaneš přes Co to je a čím nahradit.'],
  ['Deník a vlastní fotky', 'U receptu si zapíšeš poznámku, hodnocení a kolikrát jsi ho vařil, omylem zapsané vaření vrátíš z oznámení. Přehled najdeš v nastavení. Ilustrační fotku můžeš nahradit svou.'],
  ['Offline a zálohy', 'Po prvním otevření funguje kuchařka i bez signálu. V nastavení si data zálohuješ do souboru a obnovíš na jiném telefonu. Před obnovením uvidíš, co záloha obsahuje.']
];
/* =================== prohlídka =================== */
const mk = {
  search: () => '<div class="tm tm-search"><span class="f">' + ico('search') + 'tofu</span><span class="d">' + ico('dice') + '</span></div>',
  serv: () => '<div class="tm"><p class="tm-k">Suroviny</p><div class="tm-st"><span>' + ico('minus') + '</span><b>4</b><span>' + ico('plus') + '</span></div>' +
    '<p class="tm-ing"><b>600 g</b> hovězího</p><p class="tm-ing off"><b>5 lžic</b> sójové omáčky <i>doma</i></p></div>',
  cook: () => '<div class="tm"><div class="tm-prog"><i class="on"></i><i class="on"></i><i class="on"></i><i></i><i></i></div>' +
    '<p class="tm-k">Krok 3 z 5</p><span class="tm-tmr">' + ico('timer') + '10:00</span></div>',
  cart: () => '<div class="tm tm-cart"><p class="tm-k">Asijský obchod</p><p class="tm-ck">' + ico('check') + 'gochujang</p><p class="tm-k">Supermarket · Zelenina</p>' +
    '<p class="tm-ck on">' + ico('check') + 'jarní cibulka</p><p class="tm-ck">' + ico('check') + 'zázvor</p></div>',
  plan: () => '<div class="tm"><p class="tm-k">Na kdy</p><p class="tm-tl"><b>15:30</b>marinovat</p><p class="tm-tl"><b>18:40</b>začít vařit</p><p class="tm-tl on"><b>19:00</b>na stole</p></div>',
  pantry: () => '<div class="tm"><p class="tm-ck on">' + ico('check') + 'sezamový olej</p><p class="tm-ck on">' + ico('check') + 'rýžové nudle</p><p class="tm-ck">' + ico('check') + 'gochujang</p></div>',
  nav: () => '<div class="tm tm-nav"><span class="g"></span><div class="tb"><span class="on">' + ico('bowl') + '</span><span>' + ico('bag') + '</span><span>' + ico('cal') + '</span><span>' + ico('jar') + '</span></div>' +
    '<div class="tt"><span>' + ico('moon') + '</span><span>' + ico('sun') + '</span></div></div>'
};
function tourSlides() {
  const img = id => byId[id] ? photoOf(byId[id]) : 'img/cover.webp';
  return [
    {img: 'img/cover.webp', t: 'Kuchařka do kapsy', p: R.length + ' receptů z Vietnamu, Koreje, Japonska a sushi. Funguje i bez signálu a všechno, co si uložíš, zůstává v tomhle telefonu.'},
    {img: 'img/hero-vn.webp', m: 'search', t: 'Najdi, na co máš chuť', p: 'Hledej podle názvu i suroviny, diakritiku psát nemusíš. Kostka vybere recept za tebe, karusel Kuchyně zúží výběr.'},
    {img: img('kr-3'), m: 'serv', t: 'Recept na míru', p: 'Nastav porce a množství se přepočítají. Klepnutím surovinu odškrtneš, neznámé suroviny vysvětlí slovníček i s náhradou.'},
    {img: img('vn-1'), m: 'cook', t: 'Vař krok za krokem', p: 'Jeden krok přes celou obrazovku a displej nezhasne. Každý čas v postupu je časovač, který běží, i když odejdeš jinam.'},
    {img: 'img/hero-kr.webp', m: 'cart', t: 'Nákup podle obchodu', p: 'Taška v receptu přidá suroviny na seznam. Stejné věci se sečtou a seřadí podle obchodu a oddělení. Seznam pošleš jedním klepnutím.'},
    {img: 'img/hero-jp.webp', m: 'plan', t: 'Plán a čas podávání', p: 'Rozvrhni recepty do týdne. Zadej, v kolik chceš jíst, a appka spočítá, kdy začít, včetně marinování.'},
    {img: 'img/hero-su.webp', m: 'pantry', t: 'Spíž a slovníček', p: 'Odškrtni, co máš doma. Recept ukáže, co chybí, a na nákup se to nepřidá. Slovníček vysvětlí neznámé suroviny i s odkazem na zdroj.'},
    {img: img('jp-2'), m: 'nav', t: 'Ovládání jedním palcem', p: 'Dole přepínáš panely, opakované klepnutí vrátí nahoru. Spodní panely zavřeš tažením dolů. Měsíc vpravo nahoře zapne tmavý režim.'}
  ];
}
let tourI = 0;
function openTour() {
  const T = tourSlides(), el = $('#tour');
  el.innerHTML = '<div class="tr-top"><span class="tr-n" id="tr-n" aria-live="polite"></span><button class="link" data-tourend>Přeskočit</button></div>' +
    '<div class="tr-track" id="tr-track" tabindex="0" aria-label="Snímky prohlídky, listuj šipkami">' + T.map((x, i) =>
      '<section class="tr-s" aria-roledescription="snímek" aria-label="' + (i + 1) + ' z ' + T.length + '"><div class="tr-ph"><img src="' + esc(x.img) + '" alt="" decoding="async"' + (i > 1 ? ' loading="lazy"' : '') + '>' + (x.m ? mk[x.m]() : '') + '</div>' +
      '<div class="tr-tx"><h2 class="disp">' + cz(x.t) + '</h2><p>' + cz(x.p) + '</p></div></section>').join('') + '</div>' +
    '<div class="tr-foot"><div class="tr-dots" role="group" aria-label="Snímky">' + T.map((x, i) => '<button data-tourdot="' + i + '" aria-label="Snímek ' + (i + 1) + ': ' + esc(x.t) + '"><i></i></button>').join('') + '</div>' +
    '<button class="btn tr-next" id="tr-next" data-tournext>Další</button></div>';
  if (el.hidden) pushLayer('tour');
  el.hidden = false; document.body.classList.add('overlay');
  tourI = 0; tourSync();
  const tr = $('#tr-track');
  let raf = 0;
  tr.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { const i = Math.round(tr.scrollLeft / tr.clientWidth); if (i !== tourI) { tourI = i; tourSync(); } }); }, {passive: true});
  setTimeout(() => $('#tr-next').focus({preventScroll: true}), 60);
}
function tourSync() {
  const n = $$('#tour .tr-s').length;
  $$('#tour .tr-s').forEach((s, i) => { s.classList.toggle('on', i === tourI); s.setAttribute('aria-hidden', i !== tourI); s.inert = i !== tourI; });
  $$('#tour [data-tourdot]').forEach((b, i) => b.setAttribute('aria-current', i === tourI ? 'step' : 'false'));
  $('#tr-n').textContent = (tourI + 1) + ' z ' + n;
  const last = tourI === n - 1;
  $('#tr-next').textContent = last ? 'Začít vařit' : 'Další';
  $('#tr-next').classList.toggle('go', last);
  $('#tour [data-tourend]').style.visibility = last ? 'hidden' : '';
}
function tourGo(i) {
  const tr = $('#tr-track'), n = $$('#tour .tr-s').length;
  tourI = Math.max(0, Math.min(n - 1, i));
  tr.scrollTo({left: tourI * tr.clientWidth, behavior: reduced() ? 'auto' : 'smooth'});
  tourSync();
}
function hideTour() {
  const el = $('#tour'); el.hidden = true; el.innerHTML = '';
  if (!S.prefs.tourDone) { S.prefs.tourDone = true; save(); renderRails(); }
  syncOverlay();
}
const endTour = () => closeLayer('tour');

function infoSheet() {
  sheet('Co aplikace umí', '<dl class="guide">' + GUIDE.map(g => '<dt class="disp">' + cz(g[0]) + '</dt><dd>' + cz(g[1]) + '</dd>').join('') + '</dl>' +
    '<div class="foot"><button class="btn ink wide" data-close>Rozumím</button></div>');
}

/* =================== navigace =================== */
let tab = 'home';
function go(t) {
  if (t === tab) {
    if (t === 'home' && document.body.classList.contains('searching')) { closeSearch(); return; }
    window.scrollTo({top: 0, behavior: reduced() ? 'auto' : 'smooth'}); return;
  }
  if (document.body.classList.contains('searching')) closeSearch();
  tab = t;
  $$('.screen').forEach(s => s.classList.toggle('on', s.id === 's-' + t));
  $$('#tabbar button').forEach(b => { if (b.dataset.go === t) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  window.scrollTo(0, 0);
  if (t === 'cart') renderCart();
  if (t === 'plan') renderPlan();
  if (t === 'pantry') renderPantry();
  if (t === 'home') renderHome();
}
function renderAll() { renderHome(); renderCart(); renderPlan(); renderPantry(); badge(); renderTimers(); }

/* =================== události =================== */
document.addEventListener('click', e => {
  const t = e.target, hit = s => t.closest(s);

  /* časovače */
  const tm = hit('[data-timer]');
  if (tm) {
    const rid = curCook || curDetail, r = byId[rid];
    addTimer(+tm.dataset.timer, r ? r.name : 'Časovač', rid, +tm.dataset.step);
    return;
  }
  const ts = hit('[data-tstop]');
  if (ts) { S.timers = S.timers.filter(x => x.id !== ts.dataset.tstop); save(); renderTimers(); return; }

  /* oblíbené (karta i detail) */
  const fav = hit('[data-fav]');
  if (fav) {
    e.preventDefault();
    const id = fav.dataset.fav;
    S.fav[id] = !S.fav[id]; if (!S.fav[id]) delete S.fav[id];
    save(); refreshFavs(id);
    if (filters.fav && !curDetail) renderHome();
    return;
  }
  const open = hit('[data-open]');
  if (open) { e.preventDefault(); openDetail(open.dataset.open, $('#settings').hidden ? $('img', open) : null); return; }
  if (hit('[data-back]')) { closeLayer('detail'); return; }
  const dj = hit('[data-djump]');
  if (dj) { const d = $('#detail'), el = $('#' + dj.dataset.djump); d.scrollTo({top: el.getBoundingClientRect().top + d.scrollTop - 112, behavior: reduced() ? 'auto' : 'smooth'}); return; }
  const gt = hit('[data-goto]'); if (gt) { go(gt.dataset.goto); return; }
  if (hit('#toast-act')) { const a = toastAct; toastAct = null; $('#toast').classList.remove('on'); if (a) a.fn(); return; }

  /* detail */
  const sv = hit('[data-serv]');
  if (sv && curDetail) {
    const r = byId[curDetail];
    S.serv[r.id] = Math.max(1, Math.min(50, servOf(r) + (+sv.dataset.serv)));
    if (S.serv[r.id] === baseServ(r)) delete S.serv[r.id];
    save(); refreshIngs(); return;
  }
  const ing = hit('[data-ing]');
  if (ing) {
    const rid = curCook || curDetail; if (!rid) return;
    const i = ing.dataset.ing, m = S.ingdone[rid] = S.ingdone[rid] || {};
    m[i] = !m[i]; if (!m[i]) delete m[i];
    if (!Object.keys(m).length) delete S.ingdone[rid];
    save(); ing.setAttribute('aria-pressed', !!m[i]);
    if (curDetail === rid) $('#d-note').innerHTML = servNote(byId[rid]);
    return;
  }
  if (hit('[data-ingreset]') && curDetail) { delete S.ingdone[curDetail]; save(); refreshIngs(); return; }
  const ac = hit('[data-addcart]'); if (ac) { addCartSheet(ac.dataset.addcart); return; }
  const rate = hit('[data-rate]');
  if (rate && curDetail) {
    const c = S.cooked[curDetail] = S.cooked[curDetail] || {n: 0};
    c.rate = c.rate === +rate.dataset.rate ? 0 : +rate.dataset.rate;
    save(); refreshJournal(); return;
  }
  const ck = hit('[data-cooked]');
  if (ck) {
    logCooked(ck.dataset.cooked, 'Zapsáno do deníku'); return;
  }
  const ph = hit('[data-photo]'); if (ph) { pickPhoto(ph.dataset.photo); return; }
  const pl = hit('[data-plan]'); if (pl) { planSheet(pl.dataset.plan); return; }
  const co = hit('[data-cook]'); if (co) { openCook(co.dataset.cook); return; }

  /* vaření */
  if (hit('[data-cookclose]')) { closeLayer('cook'); return; }
  const cg = hit('[data-cookgo]'); if (cg) { setStep(cookStep + (+cg.dataset.cookgo)); return; }
  if (hit('[data-cookings]')) { cookIngsSheet(); return; }
  const cd = hit('[data-cookdone]');
  if (cd) {
    const id = cd.dataset.cookdone;
    delete S.cookStep[id];
    closeLayer('cook');
    logCooked(id, 'Dobrou chuť. Zapsáno do deníku'); return;
  }

  /* nákup */
  const cr = hit('[data-cart]');
  if (cr) {
    const ids = cr.dataset.cart.split(',').map(Number).filter(i => S.cart[i]);
    const to = !ids.every(i => S.cart[i].done);
    ids.forEach(i => { S.cart[i].done = to; });
    save(); renderCart(); badge(); return;
  }
  const cdl = hit('[data-cartdel]');
  if (cdl) {
    const ids = cdl.dataset.cartdel.split(',').map(Number);
    S.cart = S.cart.filter((c, i) => ids.indexOf(i) < 0);
    save(); renderCart(); badge(); return;
  }
  if (hit('#cart-share')) { shareCart(); return; }
  if (hit('#cart-clear-done')) { S.cart = S.cart.filter(c => !c.done); save(); renderCart(); badge(); return; }
  if (hit('#cart-clear')) { if (confirm('Vyprázdnit celý nákupní seznam?')) { S.cart = []; save(); renderCart(); badge(); } return; }

  /* plán */
  const dclr = hit('[data-dayclr]'); if (dclr) { delete S.plan[dclr.dataset.dayclr]; save(); renderPlan(); return; }
  const day = hit('[data-day]'); if (day) { dayPicker(+day.dataset.day); return; }
  if (hit('#plan-tocart')) { planToCart(); return; }
  const tmr = hit('[data-tmr]');
  if (tmr) {
    const id = tmr.dataset.tmr, ids = (S.timing.ids || []).filter(x => byId[x]);
    const i = ids.indexOf(id); if (i >= 0) ids.splice(i, 1); else ids.push(id);
    S.timing.ids = ids; save(); renderPlan(); return;
  }
  if (hit('#tm-add')) {
    recipePicker('Do rozvrhu', id => { const ids = (S.timing.ids || []).filter(x => byId[x]); if (ids.indexOf(id) < 0) ids.push(id); S.timing.ids = ids; save(); renderPlan(); });
    return;
  }
  if (hit('#plan-clear')) { if (confirm('Vymazat celý plán?')) { S.plan = {}; save(); renderPlan(); } return; }

  /* spíž */
  const pn = hit('[data-pantry]');
  if (pn) {
    const k = pn.dataset.pantry; S.pantry[k] = !S.pantry[k]; if (!S.pantry[k]) delete S.pantry[k];
    save(); renderPantry();
    if (pn.closest('#sheet')) pn.setAttribute('aria-pressed', !!S.pantry[k]);
    if (curDetail) refreshIngs();
    return;
  }
  const gl = hit('[data-gl]'); if (gl) { glossSheet(gl.dataset.gl); return; }

  /* domů */
  const ix = hit('[data-idx]');
  if (ix) { filters.sec = ix.dataset.idx || null; renderHome(); scrollFeed(); return; }
  const fl = hit('[data-f]'); if (fl) { filters[fl.dataset.f] = !filters[fl.dataset.f]; renderHome(); return; }
  const cu = hit('[data-cuis]'); if (cu) { filters.sec = cu.dataset.cuis; renderHome(); jumpAll(); return; }
  const mo = hit('[data-more]'); if (mo) { filters[mo.dataset.more] = true; renderHome(); jumpAll(); return; }
  if (hit('#lucky')) { const l = list(); if (!l.length) return toast('Nic k výběru'); openDetail(l[Math.floor(Math.random() * l.length)].id); return; }

  /* nastavení */
  if (hit('[data-settings]')) { openSettings(); return; }
  const tt = hit('[data-themetoggle]'); if (tt) { toggleTheme(tt); return; }
  if (hit('[data-setclose]')) { closeLayer('settings'); return; }
  const th = hit('[data-themeset]'); if (th) { S.prefs.theme = th.dataset.themeset; save(); applyTheme(); renderSettings(); return; }
  if (hit('#set-wake')) { S.prefs.wake = !S.prefs.wake; save(); renderSettings(); return; }
  if (hit('#set-offline')) { downloadPhotos(); return; }
  if (hit('#set-export')) { exportData(); return; }
  if (hit('#set-import')) { importData(); return; }
  if (hit('#set-reset')) {
    if (!confirm('Smazat oblíbené, deník, nákup, plán, spíž i vlastní fotky? Nejde to vrátit.')) return;
    localStorage.removeItem(KEY); S = load();
    DATA.pantry.have.forEach(i => { S.pantry[pantryKey(i)] = true; }); S.prefs.pantryInit = true; S.prefs.seenGuide = true; saveNow();
    Object.keys(PHOTOS).forEach(k => IDB.del(k)); PHOTOS = {};
    applyTheme(); renderAll(); renderSettings(); toast('Hotovo, čistý stůl'); return;
  }
  if (hit('#set-info')) { infoSheet(); return; }
  if (hit('[data-tour]')) { openTour(); return; }
  if (hit('[data-tourend]')) { endTour(); return; }
  if (hit('[data-tournext]')) { if (tourI >= $$('#tour .tr-s').length - 1) endTour(); else tourGo(tourI + 1); return; }
  const td = hit('[data-tourdot]'); if (td) { tourGo(+td.dataset.tourdot); return; }
  if (hit('[data-tourhide]')) { S.prefs.tourDone = true; save(); renderRails(); return; }
  if (hit('#bk-go')) { applyBackup(); return; }
  if (hit('#set-install')) {
    sheet('Přidat na plochu', '<ol class="howto"><li>Otevři tuhle stránku v Safari.</li><li>Klepni na ikonu sdílení (čtvereček se šipkou).</li>' +
      '<li>Vyber <b>Přidat na plochu</b> a potvrď.</li></ol><p class="sh-lede">Aplikace se pak spouští na celou obrazovku a funguje i bez internetu.</p>');
    return;
  }

  /* list a navigace */
  if (hit('[data-close]')) { closeSheet(); return; }
  const nb = hit('#tabbar button'); if (nb) { go(nb.dataset.go); return; }
});

function scrollFeed() {
  const top = $('#idx').getBoundingClientRect().top + scrollY - 8;
  if (scrollY > top) window.scrollTo({top: top, behavior: reduced() ? 'auto' : 'smooth'});
}
async function shareCart() {
  if (!S.cart.some(c => !c.done)) return toast('Na seznamu nic nezbývá');
  const txt = cartText();
  if (navigator.share) {
    try { await navigator.share({text: txt}); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(txt); toast('Seznam je ve schránce'); } catch (e) { toast('Sdílení tu nejde'); }
}
function planToCart() {
  let n = 0;
  Object.keys(S.plan).forEach(d => {
    const r = byId[S.plan[d]]; if (!r) return;
    const items = r.ing.filter(t => !isHead(t) && !ownedLine(t) && !isWater(t)).map(t => scaleText(t, ratioOf(r)));
    cartAdd(items, r.name); n += items.length;
  });
  toast(n ? n + ' ' + plural(n, 'položka', 'položky', 'položek') + ' na nákupu (bez toho, co máš ve spíži)' : 'Plán je prázdný');
}

/* =================== start =================== */
function fatal(msg) { $('#feed').innerHTML = '<p class="empty"><b>Aplikace se nespustila</b>' + esc(msg) + '</p>'; }
async function boot() {
  try { DATA = await (await fetch('data.json')).json(); }
  catch (e) { return fatal('Nepodařilo se načíst recepty. Zavři aplikaci a otevři ji znovu.'); }
  R = DATA.recipes; R.forEach(r => byId[r.id] = r);
  PANTRY = DATA.pantry.buy.concat(DATA.pantry.have);
  if (!S.prefs.pantryInit) { DATA.pantry.have.forEach(i => { S.pantry[pantryKey(i)] = true; }); S.prefs.pantryInit = true; }
  save();
  try { PHOTOS = await IDB.all(); } catch (e) { PHOTOS = {}; }
  try { clearTimeout(window.__BOOT_TIMER__); } catch (e) {}
  S.timers.forEach(t => { if (!t.done && leftOf(t) === 0) t.done = true; });
  applyTheme(); renderAll(); runTick();
  if (!S.prefs.seenGuide) { S.prefs.seenGuide = true; save(); setTimeout(openTour, 500); }
  document.addEventListener('keydown', e => {
    if ($('#tour').hidden) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); tourGo(tourI + 1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); tourGo(tourI - 1); }
  });

  $('#detail').addEventListener('scroll', detailScroll, {passive: true});

  /* hledání */
  $('#btn-search').onclick = openSearch;
  $('#q-cancel').onclick = closeSearch;
  $('#q').oninput = e => { filters.q = e.target.value; $('#q-clear').hidden = !filters.q; renderHome(); };
  $('#q-clear').onclick = () => { $('#q').value = ''; filters.q = ''; $('#q-clear').hidden = true; renderHome(); $('#q').focus(); };

  /* nákup: přidání položky */
  document.addEventListener('submit', e => {
    if (e.target.id !== 'cart-form') return;
    e.preventDefault();
    const i = $('#cart-new'); const v = i.value.trim(); if (!v) return;
    cartAdd([v], ''); setTimeout(() => { const n = $('#cart-new'); if (n) n.focus(); }, 30);
  });
  document.addEventListener('change', e => {
    if (e.target.id === 'tm-at' && /^\d{1,2}:\d{2}$/.test(e.target.value)) { S.timing.at = e.target.value; save(); renderPlan(); }
  });
  /* poznámka: průběžně */
  document.addEventListener('input', e => {
    if (e.target.id === 'note' && curDetail) {
      const c = S.cooked[curDetail] = S.cooked[curDetail] || {n: 0};
      c.note = e.target.value; save();
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && layers.length) { history.back(); return; }
    if (curCook && !$('#sheet').classList.contains('on') && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) setStep(cookStep + (e.key === 'ArrowRight' ? 1 : -1));
  });
  try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme); } catch (e) {}
  /* stavový řádek: průhledný nad fotkou, lakový pruh nad obsahem */
  const sb = $('#sb'); let sbRaf = 0;
  const sbSync = () => { sbRaf = 0; const h = sb.offsetHeight; if (!h) return;
    const el = document.elementFromPoint(innerWidth / 2, Math.max(1, h - 3));
    sb.classList.toggle('photo', !!(el && el.closest('.hero,.phead.photo,.d-ph,.tour,.sheet .bg'))); };
  const sbLater = () => { if (!sbRaf) sbRaf = requestAnimationFrame(sbSync); };
  document.addEventListener('scroll', sbLater, {capture: true, passive: true});
  ['click', 'popstate', 'resize', 'touchend'].forEach(t => addEventListener(t, () => { sbLater(); setTimeout(sbSync, 120); setTimeout(sbSync, 450); }, {passive: true}));
  sbSync(); setTimeout(sbSync, 600);
  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
    /* nová verze převzala řízení: obnovit hned, jen když zrovna nevaříš ani nepíšeš */
    const hadCtrl = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadCtrl || reloaded) return;
      if (!layers.length) { reloaded = true; saveNow(); location.reload(); }
      else toast('Nová verze je připravená, projeví se po dalším otevření');
    });
    navigator.serviceWorker.register('sw.js').then(reg => {
      /* appka z plochy se často jen probouzí z pozadí: novou verzi hledat i při návratu */
      let last = Date.now();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && Date.now() - last > 60000) { last = Date.now(); reg.update().catch(() => {}); }
      });
      reg.update().catch(() => {});
    }).catch(() => {});
  }
}
boot().catch(e => { try { fatal('Chyba: ' + (e && e.message ? e.message : e)); } catch (_) {} });
})();
