# TCG Fusion Studio

Esplora le fusioni di Pokémon Infinite Fusion e trasformane gli sprite in illustrazioni full-art 5:7 per carte custom, delegando la generazione a OpenAI e/o Google in una coda in background.

> Prototipo dell'MVP descritto in [PROJECT.md](PROJECT.md) (PFI-001 → PFI-008). Funziona subito, senza API key: in quel caso i provider sono **simulati** e producono immagini segnaposto, segnalate come `mock` in tutta l'interfaccia.

## Avvio rapido

Requisiti: **Node.js ≥ 22.13** (usa il modulo integrato `node:sqlite`, nessuna dipendenza nativa da compilare).

```bash
npm install
npm run dev
```

- Interfaccia: http://localhost:5175 (se la porta è occupata Vite sceglie la successiva: guarda il log)
- API: http://localhost:8787

Per le generazioni reali copia `.env.example` in `.env` e inserisci `OPENAI_API_KEY` e/o `GOOGLE_API_KEY`. Ogni provider senza chiave resta in modalità mock, indipendentemente dall'altro.

Build di produzione (il server serve anche il frontend su un'unica porta):

```bash
npm run build
npm run start -w server   # http://localhost:8787
```

## Flusso

1. **Explorer**. Blocca un lato, randomizza uno o entrambi, inverti testa e corpo e sfoglia le varianti con le frecce. La spunta **Solo fusioni con sprite custom** si applica a tutte le scelte casuali. Su FusionDex la finestra **Cerca** filtra per nome, ID, tipo, numero di fusioni custom e disponibilità di sprite per l'altro Pokémon. Usa `A` per accettare, `X` per scartare, `R` per randomizzare e `S` per invertire.
2. **Accept** apre il configuratore sull'ID esatto dello sprite scelto. **Reject** propone una nuova coppia senza alcuna richiesta AI.
3. **Configuratore**: puoi creare una o più idee. Ogni idea è *Guidata da me* (con varianti AI Creative + User Guided) oppure *Decide l'AI*, con quantità e provider (Google, OpenAI o entrambi). L'analisi AI dello sprite suggerisce 1, 3 o 5 concept e i tratti da preservare: tutto è modificabile prima dell'invio, con anteprima del prompt finale e rilevamento dei conflitti.
4. **Metti in coda**: i job partono in background e tu torni subito all'Explorer, con i lati bloccati mantenuti.
5. **Galleria**: risultati raggruppati per fusione → idea → variante, con Google e OpenAI affiancati. Da qui puoi approvare o scartare, confrontare con lo sprite o con le altre varianti, richiedere modifiche, rigenerare da zero ed esportare.
6. **Export**: uno zip con il PNG 5:7 (63,5 × 88,9 mm, risoluzione configurabile) e un file `.txt` con i dati della fusione, i crediti dello sprite e il prompt usato.

## Architettura

```
server/  Node.js + TypeScript (Express 5, node:sqlite, sharp, zod)
  src/catalog/     adapter sorgente dati (demo, import locale, FusionDex) + servizio catalogo
  src/prompts/     template versionati (Prompt B/C/D) e builder puri
  src/analysis/    analisi sprite PFI-008: schema zod, retry controllato, cache
  src/providers/   adapter immagini (OpenAI, Google, Mock) dietro un'unica interfaccia
  src/jobs/        planner, servizio studio, repository, worker persistente
  src/images/      storage su filesystem ed export 5:7 senza deformazioni
  src/routes/      API REST con validazione zod
  test/            vitest (prompt, analisi, catalogo, coda, export)
web/     React 19 + Vite + TanStack Query + React Router
  src/features/    explorer · studio · gallery · settings
  src/components/  UI riutilizzabile (Button, Modal, Segmented, Picker…)
```

Scelte principali:

- **Coda persistente su SQLite**: i job sono righe del database, prenotate con un `UPDATE … RETURNING` atomico. Sopravvivono al refresh del browser e al riavvio del server (i job interrotti tornano in coda). La concorrenza è limitata sia a livello globale sia per provider. Errori riprovabili (429, 5xx, timeout) seguono un backoff esponenziale che rispetta `Retry-After`; gli altri errori marcano il job come fallito senza toccare gli altri. Il worker gira nello stesso processo dell'API (`WORKER_MODE=inline`) oppure separato (`npm run worker -w server`).
- **Idempotenza**: ogni invio porta una `requestKey` generata dal client, e ogni job ha una chiave univoca derivata da idea, variante, provider e indice. Un doppio click o un retry di rete non creano duplicati.
- **Provider intercambiabili**: `ImageProvider` dichiara le proprie capacità (immagini di riferimento, editing, formati nativi). Per aggiungere un servizio, ad esempio `FalFluxProvider` di PFI-010, basta registrare un adapter in `providers/registry.ts`.
- **Prompt come dati**: le indicazioni dell'utente, i metadati del dataset e il JSON prodotto dall'AI vengono ripuliti (niente sequenze di template, caratteri di controllo o segnaposto) e non possono modificare impostazioni, provider o credenziali. La variante Creative non riceve mai le preferenze dell'utente; entrambi i provider ricevono lo stesso testo.
- **Versioni**: Edit (Prompt D: illustrazione come immagine 1, sprite come immagine 2) e Regenerate (Prompt C, solo sprite) creano nuove versioni della stessa linea. Le versioni precedenti restano consultabili.
- **Export 5:7**: l'immagine viene contenuta per intero, mai tagliata né deformata, e lo spazio residuo è riempito con un'estensione sfocata o con il colore dominante. Se la banda supera il 12% l'export viene segnalato per revisione.
- **API key solo lato server**: `/api/settings` espone soltanto se una chiave è configurata, mai il suo valore.

## Sorgente dati (PFI-001)

Per i file del gioco è disponibile l'import locale. FusionDex pubblica il catalogo e i crediti ricavati dagli sprite pack mensili. L'adapter FusionDex usa le schede e le immagini pubbliche del sito. [Informazioni sulla sorgente FusionDex](https://www.fusiondex.org/about/).

| Sorgente | Quando | Note |
| --- | --- | --- |
| **Import locale** | `IF_DATASET_PATH=<cartella>` | Legge una copia locale degli sprite, previa verifica delle condizioni d'uso. |
| **FusionDex** | `fusiondex.json` presente in `data/fusiondex` o in `IF_FUSIONDEX_PATH` | Carica le autofusioni locali e scarica le coppie miste quando vengono aperte nell'Explorer. |
| **Demo** | In assenza delle altre sorgenti | 24 creature inventate generate proceduralmente, con varianti, coppie senza sprite e crediti mancanti. |

Gli sprite custom sono opera di artisti della community. Le linee guida del gioco richiedono il permesso esplicito per l'uso degli sprite di fusione. L'app conserva ed esporta i crediti disponibili. [Linee guida degli artisti di Pokémon Infinite Fusion](https://hackmd.io/@PIF-Staff/SpritingGuidelines).

### Download da FusionDex

```bash
npm run download:fusiondex -w server
```

Il comando scarica le immagini del catalogo base e tutte le varianti pubblicate nelle sezioni [Self Fusions](https://www.fusiondex.org/self-fusions/) e [Triple Fusions](https://www.fusiondex.org/triple-fusions/). Il manifesto `data/fusiondex/fusiondex.json` registra pagine originali, nomi, sprite principali e crediti per variante. Le fusioni triple sono consultabili nei file scaricati. L'Explorer gestisce coppie ordinate.

Al successivo avvio il server importa il manifesto. Quando apri una coppia mista, il server recupera e conserva in locale i suoi sprite, così le visite successive usano la cache. Dopo un nuovo download puoi forzare l'import del manifesto con `npm run import:dataset -w server`.

### Import di una cartella locale

La cartella viene scansionata ricorsivamente:

- sprite di fusione: `<head>.<body>[variante].png`, ad esempio `25.6.png` e `25.6b.png`
- sprite base: `<id>.png`
- nomi (facoltativo): `pokemon.csv` con colonne `id,name[,prefix,suffix]`. Prefisso e suffisso compongono il nome della fusione.
- crediti (facoltativo): qualsiasi `*credits*.csv` con colonne `<sprite id>,<artista>`. Più artisti vanno separati da `&`, `;` o `|`.

```bash
# in .env: IF_DATASET_PATH=…
npm run import:dataset -w server
```

Nomi e crediti assenti restano assenti: l'interfaccia mostra `#ID` e "Crediti non disponibili", senza inventare nulla.

## Test

```bash
npm test
```

33 test, tutti con provider mock: nessuna chiamata a pagamento. Coprono:

- **Prompt (PFI-008)**: la variante Creative esclude i dettagli dell'utente, la Guided li include, i campi vuoti e i segnaposto vengono omessi e i due provider ricevono lo stesso testo. Coperti anche quantità, concept autonomi, sanitizzazione, Prompt D e conflitti.
- **Analisi (PFI-008)**: 1, 3 e 5 suggerimenti; limiti di quantità; JSON non valido seguito da un retry riuscito; fallback dopo il secondo errore; analisi fallita; numero errato di concept; JSON in blocco markdown; ambiguità dello sprite; cache e refresh.
- **Catalogo, coda ed export**: coppie ordinate, sprite mancante con errore esplicito, crediti `null`, lucchetti; idempotenza, più idee per fusione, conflitti e override; recupero dopo un crash; annullamento e retry; Edit sulla versione precedente e Regenerate dallo sprite; export 5:7.

## Stato rispetto alla specifica

Implementato: PFI-001 → PFI-005 e PFI-008 (orchestrazione dei prompt, analisi e test), più impostazioni (provider predefinito, concorrenza, export).

Da sapere:

- **ID dei modelli**: `gpt-image-2.6-sunburst` e `nano-banana-2.1` sono valori predefiniti presi dalla specifica, **non verificati**. Controlla gli ID esatti nella documentazione dei provider e impostali in `.env`.
- **Sezioni mancanti nel brief**: PROJECT.md salta alcune parti (PFI-006/007, sezioni 7–12, Prompt A/B/C completi). Prompt B (analisi) e il blocco di fedeltà di Prompt C sono stati ricostruiti coerentemente con i requisiti e documentati in `server/src/prompts/templates.ts`.
- **Costi**: vengono mostrati solo se configuri `*_PRICE_PER_IMAGE`. Non ci sono budget o blocchi di spesa automatici.
- **PFI-010 (FLUX + LoRA via fal.ai)**: proposta sperimentale, non implementata. L'interfaccia dei provider è già pronta ad accoglierla.
- **Cornici TCG, testi e texture di stampa**: fuori dall'MVP, come da specifica.
