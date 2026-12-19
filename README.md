# Lavagna LIM

Lavagna interattiva **desktop** per LIM, derivata integralmente dalla lavagna di
`sito-scuola-vibe` (stesse funzionalità, stesso codice Vue) e incapsulata in
un'applicazione nativa leggera capace di mostrarsi **trasparente, sempre in
primo piano e click-through** sopra le altre applicazioni.

## Tecnologia scelta: Tauri 2

| Esigenza | Perché Tauri 2 |
| --- | --- |
| Trasparenza reale della finestra | Finestra nativa con alpha (`transparent: true`) |
| Operare sulle app sottostanti | `set_ignore_cursor_events(true)` a livello di sistema operativo |
| Sempre sopra le altre app | `alwaysOnTop` / `setAlwaysOnTop` nativo |
| Software leggero e reattivo | Usa la WebView di sistema (WebView2 su Windows), binario di pochi MB e RAM molto bassa |
| Riuso del codice esistente | Il frontend resta Vue 3 + Vite + Pinia: nessuna riscrittura |
| LIM scolastiche | Windows 10/11 con WebView2 già presente; installabile come MSI/EXE |

Alternative valutate:

- **Pagina web / PWA**: una pagina non può rendere trasparente la propria
  finestra sopra il sistema operativo né ricevere clic "attraverso" essa.
- **Electron**: funziona, ma pesa ~150-250 MB, usa più RAM e ha tempi di avvio
  più lunghi; meno adatto a una LIM.

> Nota: il frontend continua a funzionare anche come normale web app
> (`npm run dev` / `npm run build`). Le funzioni native si attivano solo
> nell'eseguibile Tauri, rilevato tramite `src/desktop.ts`.

## Struttura

```
lavagna-lim/
├─ src/                      # codice della lavagna (copiato e adattato)
│  ├─ LavagnaApp.vue         # orchestratore + controlli desktop
│  ├─ LavagnaWorkspace.vue   # area di lavoro, profili, salvataggi
│  ├─ WhiteboardStage.vue    # canvas, penna, touch, forme, strumenti
│  ├─ components/            # toolbar, opzioni, libreria, profili, strumenti classe
│  ├─ desktop.ts             # bridge Tauri (click-through, always-on-top, ecc.)
│  ├─ store.ts / render.ts / geometry.ts / storage.ts / library.ts / ...
│  └─ transparent.css        # trasparenza CSS della pagina
├─ src-tauri/                # guscio desktop nativo
│  ├─ src/lib.rs             # comandi nativi + scorciatoie globali
│  ├─ src/main.rs
│  ├─ tauri.conf.json        # finestra trasparente, senza cornice, sempre sopra
│  ├─ capabilities/default.json
│  └─ icons/
├─ index.html
├─ vite.config.ts
└─ package.json
```

## Funzionalità

Tutte le funzioni della lavagna originale, più i controlli desktop:

- Penna, evidenziatore, gomma, **mouse** (canvas trasparente ai clic),
  selezione, mano, forme, testo, immagini, sfondi e pagine multiple.
- Strumenti geometrici multi-istanza: righello, squadretta, goniometro, compasso.
- Undo/redo, zoom, stampa, esportazione PNG, lezione `.lavagna.json`.
- Salvataggi locali IndexedDB con profili, salvataggio giornaliero e cronologia.
- Modalità 2 utenti con due lavagne indipendenti.
- Strumenti di classe (dado, numero, tenda, timer).
- **Desktop / LIM**:
  - **Sfondo trasparente**: rende trasparenti foglio e contenitori, mostrando
    ciò che sta dietro alla finestra.
  - **Click-through**: la finestra ignora i clic del mouse, che raggiungono le
    applicazioni sottostanti. Riattivabile con la scorciatoia globale.
  - **Sempre sopra**: mantiene la lavagna in primo piano.
  - Finestra **senza cornice** con maniglia di trascinamento in alto.
  - **Riduci / Chiudi** integrati nella barra dei controlli.

### Sfondi trasparenti e gesto rapido

I pulsanti **Sfondo trasparente**, **Click-through** e **Sempre sopra** si
trovano nella barra dei controlli in alto (sempre visibile in desktop).

### Scorciatoie globali (funzionano anche con altre app in primo piano)

| Scorciatoia | Azione |
| --- | --- |
| `Ctrl+Shift+M` | Attiva/disattiva click-through |
| `Ctrl+Shift+H` | Nasconde/mostra la finestra della lavagna |

Quando il click-through è attivo compare un piccolo badge in alto:
`Click-through attivo · premi Ctrl+Shift+M per tornare a disegnare`.

## Requisiti di sviluppo

- Node.js ≥ 22
- Rust stabile (`rustup`) con Cargo
- Prerequisiti di sistema Tauri 2:
  - **Windows**: Visual Studio Build Tools (C++), WebView2
  - **Linux**: `webkit2gtk-4.1`, `librsvg2-dev`, `libayatana-appindicator3-dev`, `build-essential`
  - **macOS**: Xcode Command Line Tools

## Comandi

```sh
npm install

# solo frontend (web / browser)
npm run dev
npm run build

# app desktop in sviluppo (Vite + Tauri)
npm run desktop:dev

# build dell'eseguibile/installer nativo
npm run desktop:build
```

Gli artefatti di `npm run desktop:build` si trovano in
`src-tauri/target/release/bundle/` (es. `msi`/`nsis` su Windows).

Per produrre gli eseguibili senza compilare in locale è incluso un workflow
GitHub Actions (`.github/workflows/build-desktop.yml`) che genera gli artefatti
Windows, macOS e Linux.

## Note e limiti

- Su Windows il click-through e la finestra trasparente funzionano con il
  compositor nativo (DWM). Su Linux la trasparenza richiede un compositor
  attivo; su Wayland le scorciatoie globali e la trasparenza possono variare in
  base al desktop environment.
- Le scorciatoie globali restano registrate finché l'app è in esecuzione.
- I salvataggi restano locali (IndexedDB della WebView), come nella versione
  web: nessun dato viene inviato in rete.
- Se il click-through viene attivato e il sistema non registra le scorciatoie
  globali, chiudere l'app dal sistema e riavviarla (lo stato non è persistente).

## Licenza

Codice derivato dal progetto `sito-scuola-vibe` della stessa scuola.
