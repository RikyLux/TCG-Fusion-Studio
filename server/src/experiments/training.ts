import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { unzipSync, zipSync, strFromU8, strToU8, type Zippable } from "fflate";
import type { FalClient } from "@fal-ai/client";
import { config } from "../config.js";
import { CatalogService } from "../catalog/catalogService.js";
import { getDb, json, now, type Database } from "../db/index.js";
import type { BenchmarkSample, DatasetSplit, ExperimentsState, FluxOptions, LoraKind, ProviderChoice, TrainingDataset, TrainingRun } from "../domain.js";
import { imageStorage } from "../images/storage.js";
import { JobRepository } from "../jobs/repository.js";
import { resolveProviders } from "../jobs/planner.js";
import { StudioService } from "../jobs/studioService.js";
import { AppError, badRequest, notFound } from "../lib/errors.js";
import { hash, newId } from "../lib/ids.js";
import { sanitizeValue } from "../prompts/builder.js";
import { getFalClient } from "../providers/fal.js";
import { getSettings } from "../settings.js";
import { estimateTraining, trainingEndpoint } from "./fluxConfig.js";
import { LoraLibrary } from "./loraLibrary.js";

const SPLITS = ["train", "validation", "test"] as const;
const archiveDir = path.join(config.dataDir, "training");
const taskInstruction = "Turn the pixel-art reference into a faithful full-art illustration.";

interface SampleRow { illustration_id: string; permission: string; instruction: string }
interface DatasetRow { id: string; name: string; manifest: string; created_at: string }
interface Entry {
  illustrationId: string; fusionId: string; split: DatasetSplit; spriteId: string; artists: string[] | null; source: string;
  provider: string; model: string; permission: string; instruction: string; spriteHash: string; imageHash: string;
}
interface Manifest { entries: Entry[]; omittedDuplicates: number }
interface FrozenPair {
  entry: Omit<Entry, "split">;
  input: Buffer;
  output: Buffer;
  signature: Awaited<ReturnType<typeof visualSignature>>;
  spriteSignature: Awaited<ReturnType<typeof visualSignature>>;
}
interface RunRow {
  id: string; dataset_id: string; kind: LoraKind; name: string; version: string; trigger: string; steps: number;
  estimate: number; status: TrainingRun["status"]; request_id: string | null; adapter_id: string | null;
  error: string | null; created_at: string; submitted_at: string | null;
}

function toDataset(row: DatasetRow): TrainingDataset {
  const manifest = json.parse<Manifest>(row.manifest, { entries: [], omittedDuplicates: 0 });
  const counts = { train: 0, validation: 0, test: 0 };
  for (const entry of manifest.entries) counts[entry.split]++;
  return { id: row.id, name: row.name, createdAt: row.created_at, counts, omittedDuplicates: manifest.omittedDuplicates };
}

function toRun(row: RunRow): TrainingRun {
  return {
    id: row.id, datasetId: row.dataset_id, kind: row.kind, name: row.name, version: row.version, trigger: row.trigger,
    steps: row.steps, estimateUsd: row.estimate, status: row.status, error: row.error, adapterId: row.adapter_id,
  };
}

export function splitFusions(fusionIds: string[]) {
  const ordered = [...new Set(fusionIds)].sort((a, b) => hash(a).localeCompare(hash(b)));
  const heldOut = ordered.length >= 3 ? Math.max(1, Math.floor(ordered.length * 0.15)) : 0;
  const test = ordered.length === 2 ? 1 : heldOut;
  return new Map(ordered.map((id, index) => [id, index < test ? "test" : index < test + heldOut ? "validation" : "train"] as const));
}

async function visualSignature(image: Buffer) {
  const pixels = await sharp(image).flatten({ background: "#ffffff" }).resize(9, 8, { fit: "fill" }).toColourspace("b-w").raw().toBuffer();
  let bits = 0n;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const index = y * 9 + x;
    bits = (bits << 1n) | (pixels[index]! > pixels[index + 1]! ? 1n : 0n);
  }
  return { bits, mean: pixels.reduce((sum, pixel) => sum + pixel, 0) / pixels.length };
}

function similar(a: Awaited<ReturnType<typeof visualSignature>>, b: Awaited<ReturnType<typeof visualSignature>>) {
  if (Math.abs(a.mean - b.mean) > 8) return false;
  let bits = a.bits ^ b.bits;
  for (let count = 0; bits !== 0n; count++) {
    if (count === 4) return false;
    bits &= bits - 1n;
  }
  return true;
}

export class TrainingService {
  private readonly repo: JobRepository;
  private readonly catalog: CatalogService;
  private readonly library: LoraLibrary;

  constructor(private readonly db: Database = getDb(), private readonly client: () => FalClient = getFalClient) {
    this.repo = new JobRepository(db);
    this.catalog = new CatalogService(db);
    this.library = new LoraLibrary(db);
  }

  private sampleInfo(id: string) {
    const illustration = this.repo.illustration(id);
    const idea = this.repo.idea(illustration.idea_id);
    const sprite = this.catalog.getSprite(idea.sprite_id);
    const job = this.repo.job(illustration.job_id);
    const metadata = json.parse<{ mock?: boolean; model?: string }>(illustration.metadata, {});
    const fusion = this.catalog.getFusion(idea.head_id, idea.body_id, sprite.source);
    const eligible = illustration.review_status === "approved" && metadata.mock === false;
    return { illustration, sprite, job, fusion, model: metadata.model ?? job.model, eligible };
  }

  state(): ExperimentsState {
    const rows = this.db.all<SampleRow>("SELECT * FROM training_samples ORDER BY created_at DESC");
    return {
      samples: rows.map((row) => {
        const { fusion, sprite, eligible, job, model } = this.sampleInfo(row.illustration_id);
        return {
          illustrationId: row.illustration_id, fusionName: fusion.name, spriteId: sprite.id, spriteUrl: sprite.url,
          illustrationUrl: `/api/illustrations/${row.illustration_id}/image`, provider: job.provider, model,
          credit: row.permission, instruction: row.instruction, eligible,
        };
      }),
      datasets: this.db.all<DatasetRow>("SELECT * FROM training_datasets ORDER BY created_at DESC").map(toDataset),
      adapters: this.library.list(),
      runs: this.db.all<RunRow>("SELECT * FROM training_runs ORDER BY created_at DESC").map(toRun),
    };
  }

  include(id: string, permission: string, instruction?: string) {
    if (!this.sampleInfo(id).eligible) throw badRequest("Serve un'illustrazione reale approvata per includerla nel dataset.");
    const credit = sanitizeValue(permission, 500);
    if (!credit) throw badRequest("Indica il riferimento al permesso d'uso per il training.");
    this.db.run(
      `INSERT INTO training_samples VALUES (?, ?, ?, ?)
       ON CONFLICT(illustration_id) DO UPDATE SET permission = excluded.permission, instruction = excluded.instruction`,
      id, credit, sanitizeValue(instruction, 1000) ?? taskInstruction, now(),
    );
  }

  exclude(id: string) {
    this.db.run("DELETE FROM training_samples WHERE illustration_id = ?", id);
  }

  private dataset(id: string) {
    const row = this.db.get<DatasetRow>("SELECT * FROM training_datasets WHERE id = ?", id);
    if (!row) throw notFound(`Dataset ${id}`);
    return row;
  }

  async freeze(name: string) {
    const rows = this.db.all<SampleRow>("SELECT * FROM training_samples ORDER BY created_at, illustration_id");
    const pairs: FrozenPair[] = [];
    const lineages = new Set<string>();
    let omittedDuplicates = 0;
    for (const row of rows) {
      const { illustration, sprite, eligible, job, model, fusion } = this.sampleInfo(row.illustration_id);
      if (!eligible) continue;
      const group = [fusion.head.id, fusion.body.id].sort((a, b) => a - b).join(".");
      const [input, output] = await Promise.all([fs.readFile(sprite.file), imageStorage.read(illustration.file)]);
      const spriteHash = hash(input.toString("base64"));
      const imageHash = hash(output.toString("base64"));
      const [signature, spriteSignature] = await Promise.all([visualSignature(output), visualSignature(input)]);
      const duplicate = lineages.has(illustration.lineage_id) || pairs.some(({ entry, signature: seen, spriteSignature: seenSprite }) =>
        entry.imageHash === imageHash || (entry.fusionId !== group &&
          (entry.spriteHash === spriteHash || similar(seen, signature) || similar(seenSprite, spriteSignature))));
      if (duplicate) {
        omittedDuplicates++;
        continue;
      }
      lineages.add(illustration.lineage_id);
      pairs.push({
        entry: { illustrationId: row.illustration_id, fusionId: group, spriteId: sprite.id, artists: sprite.artists, source: sprite.source,
          provider: job.provider, model, permission: row.permission, instruction: row.instruction, spriteHash, imageHash },
        input, output: await sharp(output).autoOrient().png().toBuffer(), signature, spriteSignature,
      });
    }
    if (!pairs.length) throw badRequest("Aggiungi almeno una coppia approvata al dataset.");
    const splits = splitFusions(pairs.map(({ entry }) => entry.fusionId));
    const manifest: Manifest = { entries: [], omittedDuplicates };
    const files: Record<DatasetSplit, Zippable> = { train: {}, validation: {}, test: {} };
    for (const { entry, input, output } of pairs) {
      const split = splits.get(entry.fusionId)!;
      const prefix = entry.illustrationId;
      files[split][`${prefix}_start.png`] = [input, { level: 0 }];
      files[split][`${prefix}_end.png`] = [output, { level: 0 }];
      files[split][`${prefix}.txt`] = strToU8(entry.instruction);
      manifest.entries.push({ ...entry, split });
    }
    const id = newId("dataset");
    const dir = path.join(archiveDir, id);
    await fs.mkdir(dir, { recursive: true });
    for (const split of SPLITS) await fs.writeFile(path.join(dir, `${split}.zip`), zipSync(files[split]));
    const row = { id, name, manifest: json.stringify(manifest), created_at: now() };
    this.db.run("INSERT INTO training_datasets VALUES (?, ?, ?, ?)", row.id, row.name, row.manifest, row.created_at);
    return toDataset(row);
  }

  manifest(id: string) {
    return json.parse<Manifest>(this.dataset(id).manifest, { entries: [], omittedDuplicates: 0 });
  }

  benchmarkSamples(id: string): BenchmarkSample[] {
    return this.manifest(id).entries.filter(({ split }) => split !== "train").map((entry) => ({
      illustrationId: entry.illustrationId,
      fusionName: this.sampleInfo(entry.illustrationId).fusion.name,
      split: entry.split as BenchmarkSample["split"],
    }));
  }

  async benchmark(id: string, input: { illustrationId: string; providers: ProviderChoice; flux?: FluxOptions; requestKey: string }) {
    const entry = this.manifest(id).entries.find((candidate) => candidate.illustrationId === input.illustrationId && candidate.split !== "train");
    if (!entry) throw badRequest("Scegli una fusione dal set di validazione o test.");
    const { illustration, sprite, fusion, eligible } = this.sampleInfo(entry.illustrationId);
    if (!eligible || !this.db.get("SELECT illustration_id FROM training_samples WHERE illustration_id = ?", entry.illustrationId)) {
      throw badRequest("Il riferimento del benchmark deve essere approvato e autorizzato nel dataset.");
    }
    if (hash((await fs.readFile(sprite.file)).toString("base64")) !== entry.spriteHash) {
      throw badRequest("Lo sprite è cambiato dal congelamento del dataset.");
    }
    if (resolveProviders(input.providers).includes("flux")) {
      const selected = input.flux ?? getSettings(this.db).fluxDefaults;
      const library = this.library.list();
      for (const { id: adapterId } of selected.adapters) {
        const adapter = library.find((candidate) => candidate.id === adapterId);
        if (!adapter?.datasetId) throw badRequest("Il benchmark richiede un adattatore con dataset di training verificabile.");
        const trainedOnFusion = this.manifest(adapter.datasetId).entries
          .some((candidate) => candidate.split === "train" && candidate.fusionId === entry.fusionId);
        if (trainedOnFusion) throw badRequest("Questa fusione è già presente nel training dell'adattatore.");
      }
    }
    const studio = new StudioService(this.db, this.catalog);
    return studio.createIdea(entry.spriteId, {
      title: `Benchmark ${entry.split} · ${fusion.name} · ${id.slice(-6)}`,
      mode: "custom",
      direction: { additionalDetails: entry.instruction, style: json.parse<{ style?: string }>(this.repo.idea(illustration.idea_id).direction, {}).style },
      variants: ["guided"], providers: input.providers, quantity: 1, flux: input.flux, compareFluxBaseline: true,
    }, input.requestKey);
  }

  archivePath(id: string, split: DatasetSplit) {
    this.dataset(id);
    return path.join(archiveDir, id, `${split}.zip`);
  }

  quote(input: Pick<TrainingRun, "datasetId" | "kind" | "name" | "version" | "trigger" | "steps">) {
    if (!toDataset(this.dataset(input.datasetId)).counts.train) throw badRequest("Il dataset non contiene coppie per il training.");
    if (this.db.get("SELECT id FROM lora_adapters WHERE name = ? AND version = ?", input.name, input.version) ||
      this.db.get("SELECT id FROM training_runs WHERE name = ? AND version = ? AND status != 'quoted'", input.name, input.version)) {
      throw new AppError(409, "adapter_version_exists", "Questa versione è già associata a un training o a un adattatore.");
    }
    const id = newId("train");
    const estimate = estimateTraining(input.kind, input.steps);
    this.db.transaction(() => {
      this.db.run("DELETE FROM training_runs WHERE name = ? AND version = ? AND status = 'quoted'", input.name, input.version);
      this.db.run(
        `INSERT INTO training_runs (id, dataset_id, kind, name, version, trigger, steps, estimate, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'quoted', ?)`,
        id, input.datasetId, input.kind, input.name, input.version, input.trigger, input.steps, estimate, now(),
      );
    });
    return toRun(this.run(id));
  }

  private run(id: string) {
    const row = this.db.get<RunRow>("SELECT * FROM training_runs WHERE id = ?", id);
    if (!row) throw notFound(`Training ${id}`);
    return row;
  }

  private async trainingArchive(row: RunRow) {
    const files = unzipSync(await fs.readFile(this.archivePath(row.dataset_id, "train")));
    const entries = this.manifest(row.dataset_id).entries.filter(({ split }) => split === "train");
    const training: Zippable = {};
    for (const entry of entries) {
      const prefix = entry.illustrationId;
      const output = files[`${prefix}_end.png`]!;
      if (row.kind === "style") {
        training[`${prefix}.png`] = [output, { level: 0 }];
        training[`${prefix}.txt`] = strToU8(`${row.trigger} full-art creature illustration in the reference style`.trim());
      } else {
        training[`${prefix}_start.png`] = [files[`${prefix}_start.png`]!, { level: 0 }];
        training[`${prefix}_end.png`] = [output, { level: 0 }];
        training[`${prefix}.txt`] = strToU8(`${row.trigger} ${strFromU8(files[`${prefix}.txt`]!)}`.trim());
      }
    }
    return zipSync(training);
  }

  async confirm(id: string, confirmedEstimate: number) {
    const row = this.run(id);
    if (row.status !== "quoted") return toRun(row);
    if (confirmedEstimate !== row.estimate || row.estimate !== estimateTraining(row.kind, row.steps)) {
      throw new AppError(409, "training_quote_changed", "Il preventivo non corrisponde al costo da confermare.");
    }
    const settings = getSettings(this.db);
    if (!settings.fluxEnabled || row.estimate > settings.trainingBudgetUsd) throw badRequest("Controlla l'attivazione di FLUX e il budget training.");
    for (const entry of this.manifest(row.dataset_id).entries.filter(({ split }) => split === "train")) {
      const sample = this.db.get<SampleRow>("SELECT * FROM training_samples WHERE illustration_id = ?", entry.illustrationId);
      if (!sample || sample.permission !== entry.permission || !this.sampleInfo(entry.illustrationId).eligible) {
        throw badRequest("Una coppia non è più autorizzata o approvata. Congela una nuova versione del dataset.");
      }
    }
    const fal = this.client();
    const claim = this.db.run("UPDATE training_runs SET status = 'submitting', submitted_at = ? WHERE id = ? AND status = 'quoted'", now(), id);
    if (!claim.changes) return toRun(this.run(id));
    let sending = false;
    try {
      const data = await this.trainingArchive(row);
      const url = await fal.storage.upload(new File([new Uint8Array(data)], `${row.dataset_id}.zip`, { type: "application/zip" }));
      sending = true;
      const response = await fal.queue.submit(trainingEndpoint(row.kind), {
        input: { images_data_url: url, trigger_phrase: row.trigger, steps: row.steps },
      });
      this.db.run("UPDATE training_runs SET status = 'queued', request_id = ? WHERE id = ?", response.request_id, id);
    } catch {
      const message = sending ? "Fal non ha confermato l'invio. Verifica le richieste su fal.ai prima di avviare un nuovo training."
        : "Caricamento del dataset non riuscito.";
      this.db.run("UPDATE training_runs SET status = ?, error = ? WHERE id = ?", sending ? "uncertain" : "failed", message, id);
    }
    return toRun(this.run(id));
  }

  async refresh(id: string) {
    const row = this.run(id);
    if (row.status === "submitting" && row.submitted_at && Date.now() - Date.parse(row.submitted_at) > 15 * 60_000) {
      this.db.run("UPDATE training_runs SET status = 'uncertain', error = ? WHERE id = ? AND status = 'submitting'",
        "Invio interrotto. Verifica la richiesta su fal.ai.", id);
      return toRun(this.run(id));
    }
    if (!row.request_id || (row.status !== "queued" && row.status !== "running")) return toRun(row);
    const fal = this.client();
    const endpoint = trainingEndpoint(row.kind);
    const remote = { requestId: row.request_id, abortSignal: AbortSignal.timeout(10_000) };
    try {
      const result = await fal.queue.status(endpoint, remote);
      if (result.status !== "COMPLETED") {
        this.db.run("UPDATE training_runs SET status = ?, error = NULL WHERE id = ? AND status IN ('queued', 'running')",
          result.status === "IN_PROGRESS" ? "running" : "queued", id);
        return toRun(this.run(id));
      }
      const { data } = await fal.queue.result(endpoint, remote);
      const url = (data as { lora_file?: { url?: string } }).lora_file?.url;
      if (!url) throw badRequest("Fal non ha restituito i pesi LoRA.");
      this.db.transaction(() => {
        if (this.run(id).adapter_id) return;
        const adapter = this.library.register({
          name: row.name, version: row.version, kind: row.kind, trigger: row.trigger,
          checkpoint: "base", datasetId: row.dataset_id, cost: row.estimate, url,
        });
        this.db.run("UPDATE training_runs SET status = 'completed', adapter_id = ?, error = NULL WHERE id = ?", adapter.id, id);
      });
    } catch (error) {
      const status = (error as { status?: number }).status;
      const failed = status === 422 || error instanceof AppError;
      this.db.run("UPDATE training_runs SET status = ?, error = ? WHERE id = ? AND status IN ('queued', 'running')",
        failed ? "failed" : row.status, failed ? "Il training è terminato senza pesi utilizzabili." : "Stato fal.ai temporaneamente indisponibile.", id);
    }
    return toRun(this.run(id));
  }
}
