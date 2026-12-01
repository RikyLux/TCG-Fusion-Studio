import { CatalogService } from "../catalog/catalogService.js";
import { config } from "../config.js";
import { getDb, json, now, type Database } from "../db/index.js";
import type {
  ArtConcept,
  ArtDirection,
  FluxOptions,
  GalleryFusion,
  IdeaInput,
  JobKind,
  PixAIOptions,
  PromptConflict,
  PromptPreview,
  ProviderId,
  ReviewStatus,
  VariantKind,
} from "../domain.js";
import { AppError, badRequest } from "../lib/errors.js";
import { hash, newId } from "../lib/ids.js";
import { buildEditPrompt, buildGenerationPrompt, cleanDirection, detectConflicts, withFluxAdapters } from "../prompts/builder.js";
import { PROMPT_VERSION } from "../prompts/templates.js";
import { getImageProvider, providerConfigured } from "../providers/registry.js";
import { estimateFlux, fluxEndpoint, type ResolvedFlux } from "../experiments/fluxConfig.js";
import { LoraLibrary } from "../experiments/loraLibrary.js";
import { planGenerations, resolveProviders, resolveVariants } from "./planner.js";
import { JobRepository, toIdea, toIllustration, toJob, type IdeaRow, type IllustrationRow, type JobRef, type JobRow } from "./repository.js";

interface EnqueueInput {
  ideaId: string;
  kind: JobKind;
  variant: VariantKind;
  provider: ProviderId;
  prompt: string;
  refs: JobRef[];
  params: Record<string, unknown>;
  parentIllustrationId?: string | null;
  idempotencyKey: string;
}

interface GenerationContext {
  direction?: ArtDirection;
  concept?: ArtConcept | null;
  lockedFeatures?: string[];
  acceptedConflicts?: string[];
  flux?: FluxOptions;
  pixai?: PixAIOptions;
}

/**
 * Logica applicativa dello studio: idee, job, revisione.
 * Le route HTTP sono solo un sottile strato di validazione sopra questa classe.
 */
export class StudioService {
  readonly repo: JobRepository;
  private readonly loras: LoraLibrary;

  constructor(
    private readonly db: Database = getDb(),
    private readonly catalog = new CatalogService(db),
  ) {
    this.repo = new JobRepository(db);
    this.loras = new LoraLibrary(db);
  }

  private plan(input: IdeaInput) {
    const items = planGenerations(input);
    const fluxJobs = items.filter(({ provider }) => provider === "flux").length;
    const flux = fluxJobs ? this.loras.forGeneration(input.flux, fluxJobs, input.compareFluxBaseline) : undefined;
    type Item = typeof items[number];
    const enrich = (item: Item, options?: ResolvedFlux, baseline = false) => ({
      ...item, baseline,
      prompt: options ? withFluxAdapters(item.prompt, options.weights) : item.prompt,
      params: { ...item.params, flux: options, pixai: item.provider === "pixai" ? input.pixai : undefined },
      costEstimate: options ? estimateFlux(options) : getImageProvider(item.provider).pricePerImage,
    });
    return items.flatMap((item) => {
      if (item.provider !== "flux" || !flux) return [enrich(item)];
      const adapted = enrich(item, flux);
      if (!input.compareFluxBaseline || !flux.weights.length) return [adapted];
      return [enrich(item, { ...flux, adapters: [], weights: [] }, true), adapted];
    });
  }

  /** Conflitti bloccanti: non overridable, oppure overridable ma non accettati esplicitamente. */
  private blockingConflicts(input: IdeaInput): PromptConflict[] {
    if (input.mode === "auto" || !resolveVariants(input).includes("guided")) return [];
    const accepted = new Set(input.acceptedConflicts ?? []);
    return detectConflicts(input.direction).filter((c) => !c.overridable || !accepted.has(c.id));
  }

  previewPrompts(input: IdeaInput): { prompts: PromptPreview[]; conflicts: PromptConflict[]; jobCount: number } {
    const plan = this.plan(input);
    const seen = new Set<string>();
    const prompts: PromptPreview[] = [];
    for (const item of plan) {
      const key = `${item.variant}|${item.index}|${item.provider}|${item.baseline}`;
      // Senza concept autonomi gli indici successivi hanno lo stesso prompt del primo: mostrarlo una volta basta.
      if (seen.has(key) || (item.index > 0 && !item.params.concept)) continue;
      seen.add(key);
      prompts.push({ variant: item.variant, provider: item.provider, prompt: item.prompt, promptVersion: PROMPT_VERSION, costEstimate: item.costEstimate });
    }
    const conflicts = input.mode === "auto" || !resolveVariants(input).includes("guided") ? [] : detectConflicts(input.direction);
    return { prompts, conflicts, jobCount: plan.length };
  }

  /**
   * Crea un'idea e mette in coda tutte le sue generazioni.
   * `requestKey` (generato dal client) rende la chiamata idempotente: un doppio click
   * o un retry di rete restituisce la stessa idea senza duplicare i job.
   */
  createIdea(spriteId: string, input: IdeaInput, requestKey: string) {
    const existing = this.db.get<IdeaRow>("SELECT * FROM ideas WHERE request_key = ?", requestKey);
    if (existing) return { idea: toIdea(existing), jobs: this.jobsForIdea(existing.id), duplicate: true };

    const sprite = this.catalog.getSprite(spriteId);
    const blocking = this.blockingConflicts(input);
    if (blocking.length) {
      throw new AppError(409, "prompt_conflict", "Le indicazioni contengono conflitti da risolvere prima dell'invio.", blocking);
    }
    const plan = this.plan(input);
    if (plan.length === 0) throw badRequest("Nessuna generazione da avviare.");

    const ideaId = newId("idea");
    const variants = resolveVariants(input);
    const providers = resolveProviders(input.providers);
    const count = this.db.get<{ n: number }>("SELECT COUNT(*) n FROM ideas WHERE sprite_id = ?", spriteId)!.n;
    const title = input.title?.trim() || (input.mode === "auto" ? `Idea automatica ${count + 1}` : `Idea ${count + 1}`);

    const concurrent = this.db.transaction(() => {
      const current = this.db.get<IdeaRow>("SELECT * FROM ideas WHERE request_key = ?", requestKey);
      if (current) return current;
      this.db.run(
        `INSERT INTO ideas (id, head_id, body_id, sprite_id, title, mode, direction, variants, providers, quantity, concepts, request_key, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ideaId, sprite.headId, sprite.bodyId, sprite.id, title.slice(0, 80), input.mode,
        json.stringify(cleanDirection(input.direction)), json.stringify(variants), json.stringify(providers),
        input.quantity, json.stringify(input.autonomousConcepts ?? []), requestKey, now(),
      );
      for (const item of plan) {
        this.enqueue({
          ideaId,
          kind: "generate",
          variant: item.variant,
          provider: item.provider,
          prompt: item.prompt,
          refs: [{ type: "sprite", spriteId: sprite.id }],
          params: { ...item.params, acceptedConflicts: input.acceptedConflicts ?? [] },
          idempotencyKey: hash(ideaId, "generate", item.variant, item.provider, item.index, item.baseline),
        });
      }
    });
    if (concurrent) return { idea: toIdea(concurrent), jobs: this.jobsForIdea(concurrent.id), duplicate: true };
    return { idea: toIdea(this.repo.idea(ideaId)), jobs: this.jobsForIdea(ideaId), duplicate: false };
  }

  private enqueue(input: EnqueueInput): JobRow {
    const existing = this.db.get<JobRow>("SELECT * FROM jobs WHERE idempotency_key = ?", input.idempotencyKey);
    if (existing) return existing;
    const provider = getImageProvider(input.provider);
    if (!providerConfigured(input.provider) && !provider.mock) throw badRequest(`Configura la chiave API di ${provider.label}.`);
    const flux = input.provider === "flux" ? input.params.flux as ResolvedFlux | undefined : undefined;
    const model = flux ? fluxEndpoint(flux) : provider.model;
    const costEstimate = flux ? estimateFlux(flux) : provider.pricePerImage;
    const id = newId("job");
    const ts = now();
    this.db.run(
      `INSERT INTO jobs (id, idea_id, kind, variant, provider, model, prompt, prompt_version, refs, params,
         parent_illustration_id, status, attempts, max_attempts, idempotency_key, cost_estimate, run_after, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 0, ?, ?, ?, ?, ?, ?)`,
      id, input.ideaId, input.kind, input.variant, input.provider, model, input.prompt, PROMPT_VERSION,
      json.stringify(input.refs), json.stringify(input.params), input.parentIllustrationId ?? null,
      config.queue.maxAttempts, input.idempotencyKey, costEstimate, ts, ts, ts,
    );
    return this.repo.job(id);
  }

  private jobsForIdea(ideaId: string) {
    return this.db.all<JobRow>("SELECT * FROM jobs WHERE idea_id = ? ORDER BY created_at", ideaId).map(toJob);
  }

  /** Prompt D: modifica usando la versione esistente (image 1) e lo sprite originale (image 2). */
  editIllustration(illustrationId: string, instructions: string, requestKey: string, provider?: ProviderId, pixaiOptions?: PixAIOptions) {
    const parent = this.repo.illustration(illustrationId);
    const parentJob = this.repo.job(parent.job_id);
    const idea = this.repo.idea(parent.idea_id);
    let prompt: string;
    try {
      prompt = buildEditPrompt(instructions);
    } catch (error) {
      throw badRequest((error as Error).message);
    }
    const target = provider ?? parentJob.provider;
    if (!getImageProvider(target).capabilities.editing) throw badRequest("Il provider selezionato non supporta la modifica.");
    const refs: JobRef[] = [{ type: "illustration", illustrationId: parent.id }];
    if (getImageProvider(target).capabilities.multipleReferences) refs.push({ type: "sprite", spriteId: idea.sprite_id });
    const previous = this.generationContext(parentJob);
    const fluxInput = target === "flux" ? this.loras.forGeneration(parentJob.provider === "flux" ? previous.flux : undefined, 1) : undefined;
    const flux = fluxInput ? {
      ...fluxInput, weights: fluxInput.weights.filter(({ kind }) => kind === "style"),
      adapters: fluxInput.adapters.filter(({ id }) => fluxInput.weights.some((weight) => weight.id === id && weight.kind === "style")),
    } : undefined;
    const job = this.enqueue({
      ideaId: idea.id,
      kind: "edit",
      variant: parentJob.variant,
      provider: target,
      prompt: flux ? withFluxAdapters(prompt, flux.weights, true) : prompt,
      refs,
      params: {
        editInstructions: instructions.trim(), basedOn: parent.id, flux,
        pixai: target === "pixai" ? pixaiOptions ?? previous.pixai : undefined,
        generation: {
          ...previous, flux: target === "flux" ? previous.flux : undefined, pixai: target === "pixai" ? previous.pixai : undefined,
        },
      },
      parentIllustrationId: parent.id,
      idempotencyKey: hash("edit", parent.id, requestKey),
    });
    return toJob(job);
  }

  /**
   * Regenerate: riparte dallo sprite (mai dall'illustrazione precedente) con Prompt C,
   * mantenendo o sostituendo le indicazioni. Il risultato è una nuova versione della stessa linea.
   */
  regenerateIllustration(
    illustrationId: string,
    options: { direction?: ArtDirection; provider?: ProviderId; acceptedConflicts?: string[]; flux?: FluxOptions; pixai?: PixAIOptions },
    requestKey: string,
  ) {
    const parent = this.repo.illustration(illustrationId);
    const parentJob = this.repo.job(parent.job_id);
    const idea = this.repo.idea(parent.idea_id);
    const previous = this.generationContext(parentJob);
    const direction = parentJob.variant === "guided" ? cleanDirection(options.direction ?? previous.direction) : {};
    if (parentJob.variant === "guided") {
      const accepted = new Set(options.acceptedConflicts ?? (options.direction ? [] : previous.acceptedConflicts ?? []));
      const blocking = detectConflicts(direction).filter((c) => !c.overridable || !accepted.has(c.id));
      if (blocking.length) throw new AppError(409, "prompt_conflict", "Le indicazioni contengono conflitti da risolvere.", blocking);
    }
    const prompt = buildGenerationPrompt({
      variant: parentJob.variant,
      direction,
      lockedFeatures: previous.lockedFeatures,
      autonomousConcept: parentJob.variant === "creative" ? previous.concept ?? undefined : undefined,
    });
    const target = options.provider ?? parentJob.provider;
    const flux = target === "flux" ? this.loras.forGeneration(options.flux ?? previous.flux, 1) : undefined;
    const job = this.enqueue({
      ideaId: idea.id,
      kind: "regenerate",
      variant: parentJob.variant,
      provider: target,
      prompt: flux ? withFluxAdapters(prompt, flux.weights) : prompt,
      refs: [{ type: "sprite", spriteId: idea.sprite_id }],
      params: {
        direction, concept: previous.concept ?? null, lockedFeatures: previous.lockedFeatures ?? [], regeneratedFrom: parent.id,
        acceptedConflicts: options.acceptedConflicts ?? previous.acceptedConflicts ?? [], flux,
        pixai: target === "pixai" ? options.pixai ?? previous.pixai : undefined,
      },
      parentIllustrationId: parent.id,
      idempotencyKey: hash("regenerate", parent.id, requestKey),
    });
    return toJob(job);
  }

  private generationContext(job: JobRow): GenerationContext {
    const params = json.parse<GenerationContext & { generation?: GenerationContext }>(job.params, {});
    if (job.kind !== "edit") return params;
    if (params.generation) return params.generation;
    return job.parent_illustration_id ? this.generationContext(this.repo.job(this.repo.illustration(job.parent_illustration_id).job_id)) : {};
  }

  cancelJob(id: string) {
    const job = this.repo.job(id);
    if (job.status === "queued") this.repo.setStatus(id, "cancelled", { error: "Annullato dall'utente" });
    else if (job.status === "running") this.db.run("UPDATE jobs SET cancel_requested = 1, updated_at = ? WHERE id = ?", now(), id);
    else throw badRequest(`Un job in stato "${job.status}" non può essere annullato.`);
    return toJob(this.repo.job(id));
  }

  /** Retry manuale di un job fallito o annullato: stesso job, stessi parametri, nessun duplicato. */
  retryJob(id: string) {
    const job = this.repo.job(id);
    if (job.status !== "failed" && job.status !== "cancelled") throw badRequest("Solo i job falliti o annullati possono essere ripetuti.");
    this.db.run(
      `UPDATE jobs SET status = 'queued', cancel_requested = 0, attempts = 0, error = NULL, finished_at = NULL,
         run_after = ?, updated_at = ? WHERE id = ?`,
      now(), now(), id,
    );
    return toJob(this.repo.job(id));
  }

  review(illustrationId: string, status: ReviewStatus) {
    this.repo.illustration(illustrationId);
    this.db.run("UPDATE illustrations SET review_status = ? WHERE id = ?", status, illustrationId);
    return toIllustration(this.repo.illustration(illustrationId));
  }

  /** Galleria: fusioni → idee → job e illustrazioni, dalla più recente. */
  gallery(): GalleryFusion[] {
    const ideas = this.db.all<IdeaRow>("SELECT * FROM ideas ORDER BY created_at DESC");
    if (ideas.length === 0) return [];
    const jobs = this.db.all<JobRow>("SELECT * FROM jobs ORDER BY created_at");
    const illustrations = this.db.all<IllustrationRow>("SELECT * FROM illustrations ORDER BY created_at");

    const groups = new Map<string, GalleryFusion>();
    for (const idea of ideas) {
      let group = groups.get(idea.sprite_id);
      if (!group) {
        const { file: _file, ...sprite } = this.catalog.getSprite(idea.sprite_id);
        group = { fusion: this.catalog.getFusion(idea.head_id, idea.body_id, sprite.source), sprite, ideas: [] };
        groups.set(idea.sprite_id, group);
      }
      group.ideas.push({
        ...toIdea(idea),
        jobs: jobs.filter((j) => j.idea_id === idea.id).map(toJob),
        illustrations: illustrations.filter((i) => i.idea_id === idea.id).map(toIllustration),
      });
    }
    return [...groups.values()];
  }
}
