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
GitHub Pages z větve `master` (kořen): https://lukasklabal.github.io/asijska-kucharka/
Repo je veřejné: https://github.com/lukasklabal/asijska-kucharka
Nasazení = commit do `master` a `git push`; Pages se přestaví samy během minuty.
Před KAŽDÝM nasazením zvednout verzi cache v `sw.js` (`kucharka-shell-vN`), jinak iPhone ukazuje starou verzi.
Všechny cesty musí zůstat relativní (web běží v podadresáři `/asijska-kucharka/`).
Service worker smí mazat jen cache začínající `kucharka-` (origin github.io sdílí víc projektů).

Původní produkce na Netlify (keen-beignet-e41f4a) má jiný origin, takže data z ní se nepřenesou samy:
ve staré appce Záloha → soubor, v nové Obnovit ze zálohy (formát v1 nová verze umí).
