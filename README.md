# Lavagna LIM

Lavagna interattiva **multi-piattaforma** per LIM, scuola, tablet e PC.
Un unico codice (Vue 3 + Vite + Pinia + Tauri 2) che diventa:

- **web app standalone**: https://romaruss.github.io/lavagna-lim/
- **sidecar** del sito `sito-scuola-vibe` (rotta `/lavagna`)
- **eseguibile desktop** Windows, Linux e macOS (trasparente, sempre in primo
  piano, click-through sulle applicazioni sottostanti)

## Architettura: una sola fonte di verità

Questo repository è la fonte di verità della lavagna:

```
lavagna-lim/
├─ src/                      codice condiviso (Vue, store, render, geometria, storage)
├─ index.html / vite.config.ts  entry e build web standalone
├─ scripts/set-version.mjs   allinea versione in package.json, Cargo.toml, tauri.conf.json
├─ src-tauri/                guscio desktop Tauri 2
└─ .github/workflows/
   ├─ ci.yml                 type-check, build web, cargo check
   ├─ release.yml            installer Win/Linux/Mac + zip web + GitHub Release
   └─ deploy-web.yml         pubblicazione web standalone su GitHub Pages
```

Il sito `sito-scuola-vibe` consuma lo stesso sorgente tramite un **git
submodule** in `packages/lavagna`; la rotta `/lavagna` importa
`@lavagna/LavagnaApp.vue` come prima, senza copie duplicate.

### Aggiornare il sito a una nuova versione della lavagna

```sh
# nel repo sito-scuola-vibe
git submodule update --init --recursive   # primo clone
cd packages/lavagna
git fetch --tags
git checkout v1.2.3                       # tag rilasciato
cd ../..
git add packages/lavagna
git commit -m "Aggiorna lavagna a v1.2.3"
```

In alternativa il puntatore del submodule può essere aggiornato automaticamente
da Renovate/Dependabot.

### Perché Tauri 2

| Esigenza | Come |
| --- | --- |
| Trasparenza reale della finestra | Finestra nativa con alpha (`transparent: true`) |
| Operare sulle app sottostanti | `set_ignore_cursor_events(true)` a livello di sistema operativo |
| Sempre sopra le altre app | `alwaysOnTop` / `setAlwaysOnTop` nativo |
| Software leggero | WebView di sistema (WebView2 su Windows), binario di pochi MB |
| Codice condiviso con il web | Stesso frontend Vue, funzioni native attivate solo se `isDesktop()` |

Il bridge desktop (`src/desktop.ts`) usa l'API globale di Tauri
(`withGlobalTauri: true` → `window.__TAURI__`), quindi **non servono dipendenze
extra** quando il sorgente viene compilato dal sito o in versione web.

## Funzionalità

- Penna, evidenziatore, gomma, **mouse** (canvas trasparente ai clic),
  selezione, mano, forme, testo, immagini, sfondi e pagine multiple.
- Strumenti geometrici multi-istanza: righello, squadretta, goniometro, compasso.
- Undo/redo, zoom, stampa, esportazione PNG, lezione `.lavagna.json`.
- Salvataggi locali IndexedDB con profili, salvataggio giornaliero e cronologia.
- Modalità 2 utenti con due lavagne indipendenti.
- Strumenti di classe (dado, numero, tenda, timer).
- **Desktop / LIM**: sfondo trasparente, click-through, sempre in primo piano,
  finestra senza cornice con maniglia di trascinamento, riduci/chiudi.

### Scorciatoie globali (desktop)

| Scorciatoia | Azione |
| --- | --- |
| `Ctrl+Shift+M` | Attiva/disattiva click-through |
| `Ctrl+Shift+H` | Nasconde/mostra la finestra della lavagna |

## Comandi

```sh
npm install

# web standalone
npm run dev               # sviluppo
npm run build             # output in dist/

# desktop (Tauri)
npm run desktop:dev       # sviluppo finestra nativa
npm run desktop:build     # installer/eseguibili in src-tauri/target/release/bundle/

# manutenzione
npm run type-check
npm run version:set -- 1.2.3   # aggiorna package.json, Cargo.toml, Cargo.lock, tauri.conf.json
```

Requisiti desktop in locale: Node 22+, Rust stabile e prerequisiti Tauri 2
(Windows: VS Build Tools C++ + WebView2; Linux: `webkit2gtk-4.1-dev`,
`libappindicator3-dev`, `librsvg2-dev`, `patchelf`; macOS: Xcode CLT).

## Release e deploy

1. Aggiorna la versione e crea il commit:
   ```sh
   npm run version:set -- 1.2.3
   git commit -am "Rilascia v1.2.3"
   git tag v1.2.3
   git push origin main --follow-tags
   ```
2. Il workflow `release` (su tag `v*`) produce:
   - GitHub Release con installer Windows (`msi`, `-setup.exe`, exe portable),
     Linux (`.deb`, `.rpm`, `.AppImage`, pacchetto pacman), macOS (`.dmg`) e
     `lavagna-web-vX.Y.Z.zip`;
   - artifact del run per ogni piattaforma.
   La versione del tag viene verificata contro `package.json` prima della pubblicazione.
3. Push su `main` → `deploy-web` pubblica automaticamente la web standalone su
   GitHub Pages.
4. Ogni PR/push su `main` → `ci` esegue type-check, build web e `cargo check`.

Gli eseguibili non sono firmati: al primo avvio Windows SmartScreen può chiedere
"Ulteriori informazioni" → "Esegui comunque"; su macOS Gatekeeper può richiedere
l'apertura tramite clic destro → Apri.

## Note e limiti

- Su Windows trasparenza e click-through usano il compositor nativo (DWM); su
  Linux serve un compositor attivo e su Wayland alcune funzioni possono variare.
- Le scorciatoie globali restano registrate finché l'app è in esecuzione.
- I salvataggi restano locali (IndexedDB della WebView): nessun dato lascia il
  dispositivo.
- Se il click-through viene attivato e le scorciatoie globali non sono
  disponibili nel sistema, chiudere e riavviare l'app (lo stato non è persistente).
