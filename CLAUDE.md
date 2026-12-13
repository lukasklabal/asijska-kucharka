# Asijská kuchařka (Vietnam · Korea · Japonsko)

Statická offline PWA bez buildu: 53 receptů (Vietnam, Korea, Japonsko, sushi, havajský bonus).
Zdroják obnoven 13. 12. 2026 z produkce: https://keen-beignet-e41f4a.netlify.app/

## Soubory
- `index.html` – obrazovky (Recepty, Nákup, Plán, Spíž)
- `app.js` – logika (filtry, hledání, „Vyber za mě", přepočet porcí, vaření krok za krokem, časovače, nákup, plán, spíž)
- `system.css` – design tokeny a komponenty, `app.css` – obrazovky (světlý/tmavý režim)
- `data.json` – obsah: `sections`, `recipes`, `pantry`, `cover`, `glossary` (slovníček surovin se zdroji; nic bez zdroje nepřidávat)
- `sw.js` – offline cache, `manifest.webmanifest`, ikony, `img/` (webp)

## Lokální náhled
`python3 -m http.server 8000` → http://localhost:8000

## Nasazení
Na stejný Netlify web, ať zůstane appka na ploše iPhonu:
`netlify link` (vybrat keen-beignet-e41f4a) a pak `netlify deploy --prod --dir .`
Před KAŽDÝM nasazením zvednout verzi cache v `sw.js` (`kucharka-shell-vN`), jinak iPhone ukazuje starou verzi.
