/* Sdílené pro náhledy vizuálních směrů: data, česká typografie, ikony.
   Náhled se řídí parametry ?s=home|detail|cook&t=light|dark&r=<id receptu> */
(function () {
'use strict';
const P = new URLSearchParams(location.search);
const N = window.NAVRH = {
  screen: P.get('s') || 'home',
  theme: P.get('t') || 'light',
  rid: P.get('r') || 'kr-3',
  step: +(P.get('k') || 2)
};
document.documentElement.dataset.theme = N.theme;
document.documentElement.dataset.screen = N.screen;

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* Česká typografie jen při vykreslení, data.json zůstává beze změny. */
function cz(t) {
  return esc(t)
    .replace(/„([^"“]*)&quot;/g, '„$1“')
    .replace(/ — /g, ' – ')
    .replace(/(^|[\s(„])([ksvzouaiKSVZOUAI]) /g, '$1$2 ')
    .replace(/(\d) (g|kg|ml|l|dl|cm|mm|min|minut|hod|°C|%)(?=[\s,.)]|$)/g, '$1 $2');
}
/* Množství na začátku suroviny oddělíme do vlastního sloupce. */
const UNIT = '(?:kg|g|ml|dl|l|cm|mm|lžíce|lžic|lžička|lžičky|lžiček|stroužky|stroužek|stroužků|plátky|plátků|hrnek|hrnky|ks|kusy|listy|list|plátek|svazek|hrst|špetka)';
const QRE = new RegExp('^((?:\\d+(?:[.,]\\d+)?|\\d+\\/\\d+|[½¼¾⅓⅔⅛])(?:\\s*[–-]\\s*\\d+(?:[.,]\\d+)?)?(?:\\s+' + UNIT + ')?)\\s+(.*)$');
function splitIng(t) {
  const m = QRE.exec(t.trim());
  if (!m) return {q: '', name: t};
  return {q: m[1].replace(/^1\/2/, '½').replace(/(\d),(\d)/, '$1,$2'), name: m[2]};
}
/* Časy v postupu jako tlačítka časovače. */
const T_RE = /(\d+(?:[.,]\d+)?)(\s*[–—-]\s*(\d+(?:[.,]\d+)?))?\s*(hodiny|hodin|hodinu|hod\.?|minuty|minut|min\.?)/gi;
function stepHTML(t, cls) {
  return cz(t).replace(T_RE, m => '<span class="' + (cls || 'tmr') + '">' + ICON.timer + m.replace(' ', ' ') + '</span>');
}
const ICON = {
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20Z"/></svg>',
  timer: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13.5" r="7"/><path d="M12 10v3.5l2.2 1.6M10 3.5h4"/></svg>',
  list: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle cx="4.5" cy="6.5" r=".6"/><circle cx="4.5" cy="12" r=".6"/><circle cx="4.5" cy="17.5" r=".6"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  minus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>',
  bowl: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11.5h18a9 9 0 0 1-18 0Z"/><path d="M8.6 8 15.4 3.4M10.4 9.4 17.2 4.8"/></svg>',
  bag: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 7.5h15l-1.3 9.2a2 2 0 0 1-2 1.8H7.8a2 2 0 0 1-2-1.8L4.5 7.5Z"/><path d="M9 7.5a3 3 0 0 1 6 0"/></svg>',
  cal: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8.5 3.5v3M15.5 3.5v3"/></svg>',
  jar: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="8.5" width="11" height="11.5" rx="2.5"/><path d="M8.5 8.5V6a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v2.5M6.5 12.5h11"/></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10-6.5Z"/></svg>',
  chevR: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  dice: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3.5"/><circle cx="9" cy="9" r="1"/><circle cx="15" cy="15" r="1"/><circle cx="15" cy="9" r="1"/><circle cx="9" cy="15" r="1"/></svg>'
};
const SEC = {vn:'Vietnam', kr:'Korea', jp:'Japonsko', su:'Sushi', hw:'Havaj'};
const plural = (n, a, b, c) => n === 1 ? a : (n > 1 && n < 5 ? b : c);

Object.assign(N, {esc, cz, splitIng, stepHTML, ICON, SEC, plural});

N.ready = fetch('../data.json').then(r => r.json()).then(d => {
  N.data = d;
  N.byId = {}; d.recipes.forEach(r => N.byId[r.id] = r);
  N.bySec = k => d.recipes.filter(r => r.sec === k);
  N.secInfo = k => (d.sections || []).find(s => s.key === k) || {key: k, title: SEC[k], sub: ''};
  return d;
});
N.mount = fn => N.ready.then(() => { document.getElementById('app').innerHTML = fn(); document.body.classList.add('ready'); });
})();
