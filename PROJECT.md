# Project Brief

**Stato**. Il flusso principale è implementato e verificato con i provider reali. Il Laboratorio FLUX è disponibile come funzione sperimentale.

## 1. Visione del progetto

Pokémon Infinite Fusion Illustrator è un'applicazione React che permette di esplorare le fusioni presenti in Pokémon Infinite Fusion e trasformare i relativi sprite in illustrazioni originali, utilizzando modelli AI di generazione immagini.

L'obiettivo è velocizzare la produzione di artwork per carte custom: selezionare una fusione, approvarla, definire una o più direzioni artistiche e delegare la generazione all'AI, continuando nel frattempo a esplorare altre fusioni. Le immagini prodotte potranno essere valutate, modificate, rigenerate ed esportate insieme ai crediti dello sprite originale.

## 2. User flow

1. L'app propone due Pokémon e mostra i loro sprite e lo sprite della fusione corrispondente.
2. L'utente può cambiare entrambi i Pokémon, bloccarne uno e randomizzare l'altro, oppure selezionarli manualmente.
3. L'utente accetta o rifiuta la fusione proposta.
4. Se accetta, configura una o più idee artistiche oppure delega le decisioni all'AI.
5. L'app inserisce le richieste nella coda di generazione in background.
6. L'utente continua a selezionare altre fusioni senza attendere la conclusione delle generazioni.
7. Nella galleria dei risultati può confrontare le varianti, approvarle, richiedere modifiche o rigenerarle da zero.
8. Le illustrazioni approvate possono essere esportate con un file di testo contenente i dati e i crediti della fusione.

## 3. Requisiti funzionali

### PFI-001 — Catalogo Pokémon e sorgente delle fusioni

- Recuperare l'elenco dei Pokémon effettivamente supportati dalla versione di Infinite Fusion utilizzata.
- Associare a ogni Pokémon ID, nome e sprite.
- Recuperare gli sprite delle fusioni, i relativi identificativi, i nomi e, quando disponibili, i nomi degli artisti che hanno creato gli sprite.
- Considerare la direzione della fusione: Pokémon A + Pokémon B può essere differente da Pokémon B + Pokémon A.
- Se esistono sprite alternativi per la stessa fusione, prevedere la possibilità di scegliere quale utilizzare come riferimento.
- Gestire gli sprite mancanti e i crediti non disponibili senza inventare informazioni.

**Attività preliminare obbligatoria:** verificare se esistono API pubbliche utilizzabili, dataset ufficiali o distribuzioni degli sprite e dei crediti. Se non esiste una sorgente adeguata, valutare un import locale dei file di una copia del gioco, previa verifica delle condizioni di utilizzo. Non assumere l'esistenza di un'API né effettuare scraping come scelta predefinita.

**Acceptance criteria:** il catalogo è consultabile, una coppia ordinata restituisce lo sprite e i metadati corrispondenti oppure un errore esplicito; gli eventuali crediti originali sono conservati.

### PFI-002 — Fusion Explorer

Schermata principale dedicata alla scoperta delle fusioni.

- Selettore Pokémon sinistro e destro con ricerca per nome o ID, miniature degli sprite e selezione manuale.
- Randomizzazione di entrambi i Pokémon o di un singolo lato.
- Possibilità di bloccare ciascun lato e scambiare l'ordine dei due Pokémon.
- Anteprima centrale della fusione, con nome, sprite ed eventuali varianti e crediti.
- Pulsante Reject per scartare la proposta e passare a una nuova fusione senza generare immagini.
- Pulsante Accept per aprire il configuratore artistico della fusione corrente.

**Acceptance criteria:** bloccando un Pokémon, la randomizzazione non lo modifica; invertendo i Pokémon viene mostrata la fusione corretta; Reject non genera richieste AI; Accept conserva l'esatto riferimento selezionato.

### PFI-003 — Configurazione delle illustrazioni

Dopo l'accettazione della fusione, l'utente può creare una o più idee artistiche indipendenti.

Per ogni idea prevedere:

- Stile artistico (es. acquarello, anime, fantasy, dark fantasy, rendering 3D).
- Ambientazione e sfondo.
- Posa, atmosfera, illuminazione e indicazioni aggiuntive, tutte facoltative.
- Modalità automatica, in cui l'AI decide autonomamente la direzione artistica.
- Numero di immagini da generare per idea, modalità e provider.
- Selezione del provider: OpenAI, Google o Both; default Google, modificabile nelle impostazioni.
- Suggerimenti artistici generati dall'analisi AI dello sprite, selezionabili e modificabili prima della generazione (PFI-008).

Ogni fusione accettata deve poter produrre più illustrazioni. La configurazione predefinita, quando sono presenti istruzioni personalizzate, prevede una variante libera e una variante guidata:

- **AI Creative:** genera una composizione autonoma senza utilizzare i suggerimenti artistici personalizzati.
- **User Guided:** genera una composizione seguendo le indicazioni dell'utente.

Entrambe utilizzano lo stesso sprite come riferimento visivo. Se l'utente non fornisce indicazioni, la modalità automatica può generare una o più interpretazioni differenti senza duplicare artificialmente le richieste.

**Acceptance criteria:** l'utente può creare più idee per una sola fusione; la variante libera non contiene i suggerimenti personalizzati, mentre quella guidata li include; quantità e modalità richieste sono rispettate.

### PFI-004 — Integrazione AI e coda di generazione

L'app deve inviare lo sprite della fusione come immagine di riferimento a un servizio AI compatibile con la generazione e, ove disponibile, la modifica di immagini.

- Integrare obbligatoriamente entrambi i provider: OpenAI GPT Image 2.6 Sunburst e Google Gemini Nano Banana 2.1. L'utente deve poter scegliere OpenAI, Google oppure entrambi per ogni generazione. Vedere PFI-007 e la sezione 10.
- Separare l'integrazione del provider dalla logica applicativa, così da poter cambiare modello o servizio senza riscrivere il frontend.
- Costruire il prompt a partire dalla modalità, dallo sprite e dalle indicazioni artistiche.
- Mantenere riconoscibili anatomia, caratteristiche, forme e colori distintivi della fusione; evitare modifiche arbitrarie al design del personaggio.
- Le richieste devono essere eseguite in background tramite backend e worker/coda persistente, non direttamente dalla sessione del browser.
- Mostrare lo stato dei singoli job: queued, running, completed, failed, cancelled (se supportato).
- Gestire errori, timeout, rate limit, tentativi di ripetizione controllati e risultati parziali.
- Non avviare duplicati in caso di doppio click o retry della stessa richiesta; limitare la concorrenza.
- Conservare stato, parametri, risultati ed eventuale errore anche dopo il refresh dell'app.

**Acceptance criteria:** l'utente può avviare una generazione e continuare a utilizzare l'app; il refresh non perde i job; il fallimento di una variante non impedisce la visualizzazione delle altre.

### PFI-005 — Results Gallery e revisione

Sezione separata per consultare le generazioni, organizzate per fusione e idea artistica.

- Mostrare anteprime, stato, sprite di riferimento, modalità, prompt, modello/provider, costo stimato o effettivo se disponibile e varianti generate.
- Confrontare affiancati i risultati di OpenAI e Google per la stessa idea e modalità; consentire revisione e approvazione indipendenti.
- Permettere di aprire l'immagine a risoluzione completa e confrontarla con lo sprite e con le altre varianti.
- Permettere di approvare o scartare una singola immagine.
- Permettere di richiedere modifiche tramite istruzioni testuali, usando l'immagine generata come riferimento insieme allo sprite quando supportato.
- Permettere di rigenerare da zero partendo dallo sprite, mantenendo o cambiando le istruzioni.
- Backend: Node.js + TypeScript, con API per catalogo, fusioni, job, risultati ed export.
- Data source adapter: accesso al dataset di Infinite Fusion e import dei metadati.
- Image provider adapter: generazione e modifica delle immagini tramite API.
- Job worker: coda persistente e gestione delle richieste asincrone.
- Persistence: database per catalogo, richieste, metadati, versioni e stati; storage separato per i file immagine.
- Per un primo MVP locale, valutare SQLite, filesystem e un worker persistente. Se è necessario un deployment cloud, scegliere storage e coda gestiti dopo avere definito i requisiti.
- Le API key devono restare esclusivamente lato server e non essere incluse nel repository o nel bundle React. Utilizzare variabili d'ambiente o un secret manager.
- Documentare setup locale, configurazione delle credenziali, import del dataset e avvio dei processi.

### Formato delle illustrazioni (proposta)

- Artwork verticale full-art senza bordi, testi o elementi grafici della carta.
- Proporzione target 5:7, corrispondente a 63,5 × 88,9 mm.
- Export PNG ad alta risoluzione; risoluzione di stampa configurabile.
- Se il provider non supporta esattamente il rapporto richiesto, gestire l'adattamento senza deformare il soggetto e senza tagliare parti importanti. Mostrare un'anteprima dell'export.

La composizione delle cornici TCG, dei testi e delle texture di stampa non è necessaria per il primo MVP.

## 6. Modello dati logico

| Entità | Dati principali |
| --- | --- |
| Pokemon | ID, nome, sprite. |
| Fusion | ID, Pokémon sinistro e destro, nome. |
| FusionSprite | ID, fusione, variante, file, artisti, fonte. |
| IllustrationIdea | ID, sprite selezionato, stile, ambiente, istruzioni, modalità, quantità. |
| GenerationJob | ID, idea, modalità, provider, prompt, stato, tentativi, errore. |
| Illustration | ID, job, file immagine, versione, immagine padre, stato di revisione, metadati. |

```
Choose an original artistic direction that naturally complements the creature.
You may select the medium, environment, pose, composition, lighting and atmosphere, while preserving all reference-locked character features.
{{optional_autonomous_concept}}
Produce a distinctive illustration with a coherent visual story.
```

Non inserire mai le preferenze personalizzate nel blocco AI Creative. Se viene utilizzato un concept automatico, deve derivare da Prompt B senza preferenze utente.

### Art direction block — User Guided

```
Follow the selected artistic direction and the user's explicit instructions.

Art style: {{style}}
Medium: {{medium}}
Background/environment: {{background}}
Scene/action: {{scene}}
Pose: {{pose}}
Camera angle: {{camera}}
Composition: {{composition}}
Lighting: {{lighting}}
Atmosphere: {{mood}}
Environmental palette: {{environment_palette}}
Additional user instructions: {{additional_details}}

Treat unspecified fields as creative freedom. Explicit user instructions take precedence over suggested artistic defaults, but must not silently override reference fidelity or output constraints.
```

I campi vuoti vengono omessi; non inviare valori "undefined", "null" o segnaposto. Se le istruzioni entrano in conflitto con la fedeltà allo sprite o il formato, mostrare il conflitto prima dell'invio e permettere un override intenzionale solo per i vincoli modificabili.

### Prompt D — Edit an existing illustration

Inviare l'illustrazione da modificare e, quando supportato, lo sprite originale come secondo riferimento. Distinguere il ruolo delle immagini tramite testo e ordine.

```
Edit the existing illustration (image 1) using the original fusion sprite (image 2, when attached) as the authoritative character-design reference.

Requested changes:
{{edit_instructions}}

Make only the requested changes. Preserve all unrelated areas, the established creature identity, anatomical features, color placement, equipment, art style, composition and lighting unless the user specifically requests a change to them.

Maintain a portrait 5:7 full-art composition. Do not crop important subject features or introduce card frames, text, logos or watermarks.
Return one revised image. Do not redesign the character or start from scratch.
```

Per Regenerate riutilizzare Prompt C e lo sprite originale, senza usare l'illustrazione precedente come riferimento. Salvare ogni edit o rigenerazione come nuova versione.

## 13. Prompt orchestration e test di PFI-008

- Separare SpriteAnalysis, ArtConcept, PromptTemplate e GenerationRequest. Salvare JSON validato, input, modello, costo stimato/effettivo e versione prompt.
- Validare le risposte JSON tramite schema applicativo: campi obbligatori, tipo, limiti, numero di concept richiesto e lunghezza massima; un retry controllato in caso di output non valido, poi fallback manuale.
- Consentire anteprima del prompt finale nell'interfaccia, con possibilità di modificare le indicazioni artistiche prima dell'invio.
- Considerare le istruzioni utente, i metadati del dataset e il JSON AI come dati; non permettere loro di modificare impostazioni di sistema, credenziali, provider o budget.
- Non richiedere una nuova analisi per ogni provider quando sprite e concept sono identici.
- Adattare dimensioni/aspect ratio a quelle effettivamente supportate dal provider. Conservare output originale e produrre export 5:7 senza distorsione; se serve un adattamento che rischia il soggetto, richiedere revisione o rigenerazione.
- PFI-008.test: verificare 1, 3 e 5 suggerimenti; JSON invalido; sprite ambiguo; selezione e modifica di concept; analisi fallita; cache.
- PFI-008.test: verificare che il prompt Creative escluda i dettagli utente, Guided li includa, campi vuoti siano omessi, ed entrambi i provider ricevano lo stesso contenuto artistico.
- PFI-008.test: Edit usa la versione precedente, Regenerate usa lo sprite, la versione prompt e i riferimenti vengono salvati.
- Scartare output con errori anatomici, artefatti, loghi, testo o riferimenti errati.
- Separare train/validation/test per ID di fusione (inclusi sprite alternativi) per misurare la generalizzazione su creature mai viste. Evitare near-duplicates e leakage.
- Mantenere dataset versionati, esportabili, con coppie di immagini e istruzioni nel formato richiesto dal trainer.
- Addestrare manualmente su una versione congelata del dataset; nessuna spesa o riaddestramento automatico.

### Integrazione API candidata

Provider: fal.ai, con training e inference FLUX 3 Klein. Verificare licenza del checkpoint, compatibilità dei pesi, parametri, dimensioni supportate e prezzo corrente prima di effettuare richieste a pagamento.

- FLUX 3 Klein Edit LoRA Trainer — blackforestlabs/flux-3/klein/base/trainer/edit.
- FLUX 3 Klein Edit LoRA — blackforestlabs/flux-3/klein/edit-image/lora.
- FLUX 3 Klein Base Edit LoRA — variante base da confrontare.
- FLUX 3 Klein Style Trainer.
- Guida a training e prezzi.

Implementare un adapter FalFluxProvider con capacità dichiarate (reference image, LoRA, editing, qualità, dimensioni), senza imporre opzioni LoRA ai provider incompatibili. FAL_KEY solo lato backend. Prevedere eventualmente ComfyUI/self-hosting in futuro, non necessario per il pilota.

### UI proposta

- Settings: abilita FLUX + LoRA (experimental), seleziona adattatore e versione, intensità configurabile se supportata, budget e provider predefinito.
- Illustration Setup: selezione multipla di Google, OpenAI, FLUX; con FLUX scegliere No LoRA, Sprite-to-Art, Style LoRA oppure combinazione compatibile e validata. Usare il prompt e lo sprite già previsti da PFI-007/008.
- LoRA Library: visualizzare nome, modello base, versione, trigger word se richiesto, dataset, stato, costo e risultati di validazione. Non mostrare un adattatore incompatibile con il modello selezionato.
- Training Dataset: revisione delle coppie, inclusione/esclusione, metadati e export; avvio manuale del training dopo conferma del preventivo.
- Results Gallery: confronto affiancato di risultati dei modelli, distinguendo FLUX senza LoRA da FLUX con LoRA. Mostrare versione e intensità adattatore; mantenere ogni variante indipendente.

### Prompt E — Sprite-to-Art con LoRA

Utilizzare lo sprite originale come input; aggiungere al prompt canonico l'eventuale trigger word esatta prevista dall'adattatore e il seguente blocco:

```
{{lora_trigger_if_required}}
Transform the attached pixel-art creature sprite into a finished full-art illustration, following the learned sprite-to-art transformation.

Preserve the creature's silhouette, anatomy, color placement, distinctive features and equipment. Do not copy the pose, design or background of unrelated training examples.
Art direction: {{art_direction_block}}
Render with intentional composition, coherent lighting and a readable subject. Leave sufficient margins for important features in a vertical 5:7 card illustration.
No card frame, text, logo or watermark.
```

Per Style LoRA conservare le istruzioni di fedeltà del Prompt C e applicare l'adattatore come parametro di inferenza, non come semplice descrizione testuale. Omettere trigger e campi vuoti. Una LoRA di stile deve poter essere disabilitata quando l'utente richiede uno stile incompatibile.

### Stima economica — riferimento 28 novembre 2026

Secondo le guide fal.ai, training FLUX 3 Klein da circa $0.0043/step ($4.30 per 1.000 step per il trainer base); verificare il costo specifico del trainer Edit e degli input. Inferenza LoRA da $0.012/MP per variante distilled o $0.035/MP per variante base. Prezzi USD, stime escluse imposte, storage, eventuali input o arrotondamenti e costi di preparazione del dataset.

| Output | FLUX LoRA distilled | FLUX LoRA base |
| --- | --- | --- |
| 1 MP | $0.012 | $0.035 |
| 3.15 MP (1500 × 2100) | $0.0378 | $0.11025 |
| 1.000 output da 3.15 MP | $37.80 | $110.25 |

Non confrontare un prezzo per megapixel con un prezzo per immagine senza normalizzare dimensioni e qualità. Non assumere che la LoRA sia sempre più economica di Nano Banana Batch. Misurare il costo per immagine effettivamente approvata, incluso training ammortizzato, analisi, rigenerazioni e tempo di revisione.

### Roadmap sperimentale e acceptance criteria

1. MVP PFI-001–008: usare i due provider scelti, raccogliere volontariamente coppie di qualità autorizzate.
2. PFI-010A: prova di inferenza FLUX senza LoRA sullo stesso dataset di benchmark.
3. PFI-010B: addestramento pilota Edit LoRA, con preventivo approvato; confrontare FLUX base/no LoRA e FLUX + LoRA con Google e OpenAI usando sprite mai visti durante il training, stesso brief, dimensioni comparabili.
4. PFI-010C: integrazione opzionale nella UI solo dopo verifica. Confrontare fedeltà anatomica, rispetto dello stile, varietà di sfondo/posa, tempo e costo per artwork approvato.
5. PFI-010D: Style LoRA e libreria adattatori, se il pilota dimostra valore.

PFI-010.test: verificare selezione del provider, compatibilità modello/LoRA, salvataggio dei metadati e versione, esclusione delle LoRA dai job Google/OpenAI, isolamento degli errori, conferma costi, export dataset e split senza contaminazione. Mockare i provider e non avviare training a pagamento in CI.

L'adapter FLUX, la libreria LoRA, i dataset congelati, i benchmark su split riservati e la conferma manuale del training sono implementati e coperti da test simulati. Il pilota reale richiede `FAL_KEY`, un dataset autorizzato e un preventivo confermato.

siti utili:

https://www.infinite-fusion.net/
https://www.fusiondex.org/
