# deck-web — editor web de los Stream Decks

La web guarda `deck.json` e íconos en Netlify Blobs (no hay base de datos). La PC los baja con `deck-sync`.

- `public/` web (sin framework) · `public/modelo.js` reglas compartidas con la API; espejo de `deck_modelo.py` / `deck-aplicar.py`.
- `netlify/functions/` API (`api.mjs`) y login con límite de intentos (`login.mjs`).
- Variables en Netlify: `DECK_PASSWORD`, `DECK_SESSION_SECRET`, `DECK_SYNC_TOKEN`.
- Local: crear `.env` con esas tres variables y `npx netlify-cli dev`.
- Publicar: `npx netlify-cli deploy --prod`.

## En otro equipo

    git clone https://github.com/yftorrezg/deck-web.git && cd deck-web && npm install
    npx netlify-cli login && npx netlify-cli link --name yafer-decks   # solo para publicar

Para **editar teclas** no hace falta el repo: basta la web. Los scripts de la PC (`deck-sync`, `deck-aplicar.py`)
y `deck.json` viven en `~/Documentos/StreamDeck` de la PC con los decks y no forman parte de este repo.
