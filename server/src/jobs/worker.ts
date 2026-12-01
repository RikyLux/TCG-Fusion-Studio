import fs from "node:fs/promises";
import { recordApiUsage, startApiUsage } from "../analytics/analytics.js";
import { CatalogService } from "../catalog/catalogService.js";
import { config } from "../config.js";
import { getDb, json, now, type Database } from "../db/index.js";
import type { PixAIOptions, ProviderId } from "../domain.js";
import type { ResolvedFlux } from "../experiments/fluxConfig.js";
import { ProviderError } from "../lib/errors.js";
import { newId } from "../lib/ids.js";
import { imageStorage } from "../images/storage.js";
import { PROVIDER_IDS, getImageProvider } from "../providers/registry.js";
import type { ImageInput, ImageRequest } from "../providers/types.js";
import { getSettings } from "../settings.js";
import { JobRepository, type JobRef, type JobRow } from "./repository.js";

const log = (...args: unknown[]) => console.log(`[worker ${new Date().toLocaleTimeString()}]`, ...args);

/** Backoff esponenziale con jitter, rispettando Retry-After quando il provider lo indica. */
export function retryDelayMs(attempt: number, retryAfterMs?: number) {
  if (retryAfterMs) return Math.min(retryAfterMs, 5 * 60_000);
  return Math.min(2 ** attempt * 2000, 60_000) + Math.random() * 1000;
}

/**
 * Worker persistente: legge i job dal database, quindi sopravvive a refresh del browser
 * e a riavvii del server. Può girare nello stesso processo dell'API o separato.
 */
export class JobWorker {
  private readonly repo: JobRepository;
  private readonly catalog: CatalogService;
  private readonly active = new Map<string, { provider: ProviderId; controller: AbortController }>();
  private timer: NodeJS.Timeout | undefined;
  private ticking = false;

  constructor(private readonly db: Database = getDb()) {
    this.repo = new JobRepository(db);
    this.catalog = new CatalogService(db);
  }

  start() {
    const recovered = this.repo.recoverInterrupted();
    if (recovered) log(`${recovered} job interrotti rimessi in coda`);
    this.timer = setInterval(() => void this.tick(), config.queue.pollIntervalMs);
    void this.tick();
    log("avviato");
  }

  async stop() {
    clearInterval(this.timer);
    for (const { controller } of this.active.values()) controller.abort(new Error("arresto del worker"));
  }

  async tick() {
    if (this.ticking) return;
    this.ticking = true;
    try {
      this.propagateCancellations();
      const settings = getSettings(this.db);
      while (this.active.size < settings.concurrency) {
        const available = PROVIDER_IDS.filter(
          (id) => [...this.active.values()].filter((a) => a.provider === id).length < settings.perProviderConcurrency,
        );
        const job = this.repo.claimNext(available);
        if (!job) break;
        void this.process(job);
      }
    } catch (error) {
      log("errore nel ciclo della coda:", error);
    } finally {
      this.ticking = false;
    }
  }

  /** Le richieste di annullamento sono scritte nel DB (anche da un altro processo): qui si interrompe la chiamata. */
  private propagateCancellations() {
    if (this.active.size === 0) return;
    const ids = [...this.active.keys()];
    const rows = this.db.all<{ id: string }>(
      `SELECT id FROM jobs WHERE cancel_requested = 1 AND id IN (${ids.map(() => "?").join(",")})`,
      ...ids,
    );
    for (const { id } of rows) this.active.get(id)?.controller.abort(new Error("annullato dall'utente"));
  }

  private async process(job: JobRow) {
    const controller = new AbortController();
    this.active.set(job.id, { provider: job.provider, controller });
    log(`▶ ${job.id} ${job.kind}/${job.variant} → ${job.provider} (tentativo ${job.attempts}/${job.max_attempts})`);
    try {
      const provider = getImageProvider(job.provider);
      const images = await this.loadReferences(json.parse<JobRef[]>(job.refs, []));
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(config.queue.jobTimeoutMs)]);
      const params = json.parse<{ flux?: ResolvedFlux; pixai?: PixAIOptions }>(job.params, {});
      const flux = job.provider === "flux" ? params.flux : undefined;
      const pixai = job.provider === "pixai" ? params.pixai : undefined;
      const resumable = job.provider === "flux" || job.provider === "pixai";
      const remoteId = resumable ? this.externalId(job.id) : undefined;
      let expectedId = remoteId;
      let usageId: string | undefined;
      const startUsage = (id: string) => {
        startApiUsage(this.db, id, job.provider, job.kind);
        usageId = id;
      };
      const remoteUsageId = (id: string) => `${job.id}:remote:${id}`;
      const onSubmit = provider.mock ? undefined : () => {
        if (!this.owns(job)) throw new ProviderError("Il job è già gestito da un altro tentativo.", false);
        startUsage(newId("api"));
      };
      const onUsage: ImageRequest["onUsage"] = provider.mock ? undefined : (result, generated) => {
        if (!usageId) onSubmit?.();
        if (usageId) recordApiUsage(this.db, usageId, { ...result, costEstimate: result.costEstimate ?? (generated ? job.cost_estimate : null) });
      };
      if (remoteId && !provider.mock) startUsage(remoteUsageId(remoteId));
      const request = {
        prompt: job.prompt, images, signal, seed: `${job.id}:${job.attempts}`, flux, pixai, remoteId, onSubmit, onUsage,
        saveRemoteId: resumable ? (id: string | null) => {
          const nextUsageId = usageId && (id ? remoteUsageId(id) : newId("api"));
          this.db.transaction(() => {
            if (!this.owns(job) || this.externalId(job.id) !== expectedId) {
              throw new ProviderError("Il task è già gestito da un altro tentativo.", false);
            }
            if (id === null) this.db.run("DELETE FROM job_external_requests WHERE job_id = ?", job.id);
            else this.db.run("INSERT INTO job_external_requests VALUES (?, ?) ON CONFLICT(job_id) DO UPDATE SET request_id = excluded.request_id", job.id, id);
            if (usageId && nextUsageId) this.db.run("UPDATE api_usage SET id = ? WHERE id = ?", nextUsageId, usageId);
          });
          usageId = nextUsageId;
          expectedId = id ?? undefined;
        } : undefined,
      };
      const result = job.kind === "edit" ? await provider.edit(request) : await provider.generate(request);
      onUsage?.(result, true);

      if (this.isCancelRequested(job.id)) {
        this.repo.setStatus(job.id, "cancelled", { error: "Annullato dall'utente" });
        return;
      }
      const saved = await this.saveIllustration(job, result.data, {
        provider: job.provider,
        model: result.model,
        mock: provider.mock,
        promptVersion: job.prompt_version,
        references: images.map((i) => i.role),
        actualCost: result.actualCost ?? null,
        creditsUsed: result.creditsUsed,
        usageId,
        costEstimate: result.costEstimate ?? job.cost_estimate,
        raw: result.raw ?? null,
        flux: flux ? { checkpoint: flux.checkpoint, quality: flux.quality, weights: flux.weights.map(({ name, version, kind, scale }) => ({ name, version, kind, scale })) } : undefined,
        pixai,
      });
      if (saved) log(`✔ ${job.id}`);
    } catch (error) {
      this.handleFailure(job, error);
    } finally {
      this.active.delete(job.id);
    }
  }

  private handleFailure(job: JobRow, error: unknown) {
    if (!this.owns(job)) return;
    if (this.isCancelRequested(job.id)) {
      this.repo.setStatus(job.id, "cancelled", { error: "Annullato dall'utente" });
      log(`✖ ${job.id} annullato`);
      return;
    }
    const providerError = error instanceof ProviderError ? error : new ProviderError((error as Error)?.message ?? String(error), false);
    if (providerError.retryable && job.attempts < job.max_attempts) {
      const delay = retryDelayMs(job.attempts, providerError.retryAfterMs);
      this.repo.setStatus(job.id, "queued", {
        error: `Tentativo ${job.attempts} fallito: ${providerError.message}`,
        runAfter: new Date(Date.now() + delay).toISOString(),
      });
      log(`↻ ${job.id} riprova tra ${Math.round(delay / 1000)}s — ${providerError.message}`);
    } else {
      this.repo.setStatus(job.id, "failed", { error: providerError.message });
      log(`✖ ${job.id} fallito — ${providerError.message}`);
    }
  }

  private isCancelRequested(id: string) {
    return this.db.get<{ c: number }>("SELECT cancel_requested c FROM jobs WHERE id = ?", id)?.c === 1;
  }

  private externalId(jobId: string) {
    return this.db.get<{ request_id: string }>("SELECT request_id FROM job_external_requests WHERE job_id = ?", jobId)?.request_id;
  }

  private owns(job: JobRow) {
    return !!this.db.get("SELECT 1 FROM jobs WHERE id = ? AND status = 'running' AND attempts = ? AND started_at = ?",
      job.id, job.attempts, job.started_at);
  }

  private async loadReferences(refs: JobRef[]): Promise<ImageInput[]> {
    return Promise.all(
      refs.map(async (ref) => {
        if (ref.type === "sprite") {
          const sprite = this.catalog.getSprite(ref.spriteId);
          return { data: await fs.readFile(sprite.file), mimeType: "image/png", role: `fusion-sprite:${sprite.id}` };
        }
        const illustration = this.repo.illustration(ref.illustrationId);
        return { data: await imageStorage.read(illustration.file), mimeType: imageStorage.mimeType(illustration.file), role: `previous-version:${illustration.id}` };
      }),
    );
  }

  private async saveIllustration(job: JobRow, data: Buffer, metadata: Record<string, unknown>) {
    const id = newId("ill");
    const stored = await imageStorage.save(id, data);
    let published = false;
    try {
      published = this.db.transaction(() => {
        if (!this.owns(job)) return false;
        if (this.isCancelRequested(job.id)) {
          this.repo.setStatus(job.id, "cancelled", { error: "Annullato dall'utente" });
          return false;
        }
        let version = 1;
        let lineage = id;
        if (job.parent_illustration_id) {
          const parent = this.repo.illustration(job.parent_illustration_id);
          lineage = parent.lineage_id;
          version = (this.db.get<{ v: number }>("SELECT MAX(version) v FROM illustrations WHERE lineage_id = ?", lineage)?.v ?? 0) + 1;
        }
        this.db.run(
          `INSERT INTO illustrations (id, job_id, idea_id, file, width, height, version, parent_id, lineage_id, review_status, metadata, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
          id, job.id, job.idea_id, stored.file, stored.width, stored.height, version, job.parent_illustration_id, lineage,
          json.stringify({ ...metadata, kind: job.kind, variant: job.variant }), now(),
        );
        this.repo.setStatus(job.id, "completed");
        return true;
      });
      return published;
    } finally {
      if (!published) await fs.rm(imageStorage.resolve(stored.file), { force: true }).catch(() => undefined);
    }
  }
}
