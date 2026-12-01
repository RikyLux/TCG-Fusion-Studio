# TCG Fusion Studio

Esplora le fusioni di Pokémon Infinite Fusion e trasformane gli sprite in illustrazioni full-art 5:7 per carte custom. OpenAI, Google, PixAI e il provider sperimentale FLUX elaborano le richieste in una coda in background.

La specifica è in [PROJECT.md](PROJECT.md). Il catalogo è utilizzabile anche prima di configurare le chiavi per la generazione. I provider simulati sono riservati ai test automatizzati.

## Avvio rapido

Requisiti: **Node.js ≥ 22.13** (usa il modulo integrato `node:sqlite`, nessuna dipendenza nativa da compilare).

```bash
npm install
npm run dev
```

- Interfaccia: http://localhost:5175 (se la porta è occupata Vite sceglie la successiva: guarda il log)
- API: http://localhost:8787

Per generare immagini, usa `.env.example` come riferimento per `.env` e inserisci `OPENAI_API_KEY` e/o `GOOGLE_API_KEY`. I modelli predefiniti sono `gpt-image-2.6-sunburst` e `gemini-nano-banana-2.1`. I provider diventano selezionabili dopo la configurazione delle rispettive chiavi.

Build di produzione (il server serve anche il frontend su un'unica porta):

```bash
npm run build
npm run start -w server   # http://localhost:8787
```

## Flusso

1. **Explorer**. Blocca un lato, randomizza uno o entrambi, inverti testa e corpo e sfoglia le varianti con le frecce. Il browser conserva la coppia, lo sprite e i lucchetti. **Cerca** mostra sei Pokémon per riga in una lista scorrevole per generazione. Su FusionDex puoi filtrare anche per tipo, numero di fusioni custom e disponibilità di sprite per l'altro Pokémon. Usa `A` per accettare, `X` per scartare, `R` per randomizzare e `S` per invertire.
2. **Accept** apre il configuratore sull'ID esatto dello sprite scelto. **Reject** propone una nuova coppia senza alcuna richiesta AI.
3. **Configuratore**. Ogni idea può usare più provider configurati e una direzione automatica (*AI Creative*) o guidata (*User Guided*). L'analisi AI dello sprite suggerisce 1, 3 o 5 concept e i tratti da preservare. La sezione **LoRA** spiega come scegliere gli adattatori con FLUX o PixAI. Puoi rivedere il prompt e risolvere i conflitti prima dell'invio.
4. **Metti in coda**: i job partono in background e tu torni subito all'Explorer, con i lati bloccati mantenuti.
5. **Galleria**. Apri una raccolta per sprite, oppure passa con il mouse sulla copertina per scegliere una versione dalle anteprime. Puoi approvare, scartare, modificare o riaprire lo Studio sullo stesso sprite.
6. **Export**. Visualizza l'anteprima 5:7 e scarica le illustrazioni approvate come ZIP con un PNG adatto alla stampa (63,5 × 88,9 mm) e un file di crediti.
7. **Analytics**. Consulta illustrazioni, approvazioni, archivi esportati e costi per provider e attività. Gli importi effettivi e stimati sono in USD. I crediti PixAI hanno una colonna dedicata.

## Architettura

```
server/  Node.js + TypeScript (Express 5, node:sqlite, sharp, zod)
  src/catalog/     import locale, FusionDex e servizio catalogo
  src/experiments/ dataset, benchmark, LoRA e training su fal.ai
  src/prompts/     template versionati (Prompt B/C/D) e builder puri
  src/analysis/    analisi sprite PFI-008: schema zod, retry controllato, cache
  src/providers/   adapter immagini (OpenAI, Google, PixAI, FLUX) e simulazioni per i test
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
- `ImageProvider` dichiara capacità, riferimenti, editing e formati. L'adapter FLUX dichiara anche risoluzioni e compatibilità LoRA.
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

## PixAI

Imposta `PIXAI_API_KEY` in `.env` e riavvia il server. PixAI compare tra i provider nel configuratore, nelle impostazioni e nei confronti in galleria. L'adapter usa Tsubaki.3 per generazione, rigenerazione e modifica con immagini di riferimento, con una risoluzione di 960 × 1344 (5:7). Puoi aggiungere ID di versione LoRA compatibili con Tsubaki.3 e regolarne l'intensità. [Attivazione API PixAI](https://platform.pixai.art/en/docs/quick-start/enroll-in-api) · [Riferimenti visivi](https://platform.pixai.art/en/docs/quick-start/examples/consistent-characters) · [Modelli e LoRA](https://platform.pixai.art/en/docs/quick-start/examples/models-and-loras).

La coda conserva l'ID del task PixAI e la galleria mostra i crediti addebitati quando l'API li restituisce. L'annullamento nello Studio interrompe l'attesa locale. Il task inviato può continuare su PixAI. [Task e crediti PixAI](https://platform.pixai.art/en/docs/features).

## Laboratorio FLUX e LoRA

Per l'inferenza, configura `FAL_KEY` e abilita FLUX nelle Impostazioni. Scegli checkpoint, risoluzione, adattatori compatibili, intensità e budget. La galleria mostra il modello e i pesi usati.

1. Dalla galleria aggiungi al dataset le coppie approvate indicando il riferimento all'autorizzazione.
2. Nel Laboratorio congela una versione e scarica il manifesto o gli ZIP di training, validazione e test. Varianti e direzioni della stessa coppia condividono lo split. Il congelamento esclude i duplicati rilevati.
3. Chiedi un preventivo per Sprite-to-Art o Stile. La conferma esplicita avvia il training entro il budget e carica soltanto lo split training. I pesi risultanti compaiono nella Libreria LoRA.
4. Avvia un benchmark su una fusione riservata alla validazione o al test. Con un adattatore selezionato, il confronto include un baseline senza LoRA nello stesso checkpoint. Valuta il risultato nella Libreria.

Le stime integrate sono $4,22 per 1.000 passi con una reference per coppia nell'Edit Trainer e $4,30 per 1.000 passi nello Style Trainer. I pesi aperti FLUX 3 Klein sono distribuiti con la FLUX Kommunity License. [Prezzi Edit Trainer](https://fal.ai/models/blackforestlabs/flux-3/klein/base/trainer/edit) · [Prezzi Style Trainer](https://fal.ai/models/blackforestlabs/flux-3/klein/base/trainer) · [Licenza del checkpoint](https://bfl.ai/models/flux-3-image-klein).

## Test

```bash
npm test
```

La suite automatizzata usa provider simulati e copre:

- **Prompt (PFI-008)**: la variante Creative esclude i dettagli dell'utente, la Guided li include, i campi vuoti e i segnaposto vengono omessi e i due provider ricevono lo stesso testo. Coperti anche quantità, concept autonomi, sanitizzazione, Prompt D e conflitti.
- **Analisi (PFI-008)**: 1, 3 e 5 suggerimenti; limiti di quantità; JSON non valido seguito da un retry riuscito; fallback dopo il secondo errore; analisi fallita; numero errato di concept; JSON in blocco markdown; ambiguità dello sprite; cache e refresh.
- **Catalogo, coda ed export**: coppie ordinate, sprite mancante con errore esplicito, crediti `null`, lucchetti; idempotenza, più idee per fusione, conflitti e override; recupero dopo un crash; annullamento e retry; Edit sulla versione precedente e Regenerate dallo sprite; export 5:7.
- **FLUX e LoRA**. Copre baseline, compatibilità, budget, isolamento dai provider standard, ripresa della coda fal.ai, split, formato degli archivi e conferma idempotente del training.
- **PixAI**. Copre caricamento ordinato delle reference, LoRA compatibili, crediti addebitati, risposta ambigua al momento dell'invio e ripresa del task dal database.

## Stato rispetto alla specifica

La prova reale ha completato una generazione per ciascun provider, una rigenerazione OpenAI, una modifica Google, un'analisi riutilizzata dalla cache e uno ZIP 1500 × 2100 con crediti. FLUX e training sono stati verificati con un client simulato e richiedono `FAL_KEY` per il collaudo reale.

Da sapere:

- Gli ID correnti sono documentati dai due provider. [OpenAI](https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst) · [Google](https://aistudio.google.com/docs/models/gemini-nano-banana-2.1).
- Il brief richiama PFI-006 e PFI-007 senza sezioni autonome. L'export e i template versionati coprono i requisiti di stampa e integrazione esplicitati nel documento.
- Configura `*_PRICE_PER_IMAGE` per le stime di OpenAI e Google e `GOOGLE_PRICE_PER_ANALYSIS` per il costo stimato di un'analisi. I budget di FLUX e training si configurano nelle Impostazioni.
