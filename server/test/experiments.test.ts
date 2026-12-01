import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { unzipSync, strFromU8 } from "fflate";
import type { FalClient } from "@fal-ai/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CatalogService } from "../src/catalog/catalogService.js";
import { config } from "../src/config.js";
import { Database, now } from "../src/db/index.js";
import type { IdeaInput } from "../src/domain.js";
import { LoraLibrary } from "../src/experiments/loraLibrary.js";
import { TrainingService } from "../src/experiments/training.js";
import { imageStorage } from "../src/images/storage.js";
import { StudioService } from "../src/jobs/studioService.js";
import { FalFluxProvider } from "../src/providers/fal.js";
import { toProviderError } from "../src/providers/http.js";
import { updateSettings } from "../src/settings.js";

const idea: IdeaInput = { mode: "custom", direction: { style: "Watercolor" }, variants: ["guided"], providers: "google", quantity: 1 };
const folder = path.join(config.dataDir, "experiments-test");
const image = (shade: number) => sharp({ create: { width: 40, height: 56, channels: 3, background: { r: shade, g: shade, b: shade } } }).png().toBuffer();

async function setup() {
  const db = new Database(":memory:");
  const samples = [
    { headId: 1, bodyId: 2, variant: "", shade: 0 },
    { headId: 2, bodyId: 1, variant: "a", shade: 20 },
    { headId: 3, bodyId: 4, variant: "", shade: 80 },
    { headId: 5, bodyId: 6, variant: "", shade: 160 },
    { headId: 1, bodyId: 6, variant: "", shade: 240 },
  ];
  await fs.mkdir(folder, { recursive: true });
  const fusionSprites = await Promise.all(samples.map(async ({ headId, bodyId, variant, shade }) => {
    const file = path.join(folder, `${headId}.${bodyId}${variant}.png`);
    await fs.writeFile(file, await image(shade));
    return { headId, bodyId, variant, file, artists: ["Fixture author"] };
  }));
  const catalog = new CatalogService(db);
  await catalog.ensureImported({
    id: "fixture", label: "Fixture", isDemo: false,
    load: async () => ({ source: "fixture", warnings: [], fusionSprites,
      pokemon: Array.from({ length: 6 }, (_, index) => ({ id: index + 1, name: `Fixture ${index + 1}`, spriteFile: null })),
    }),
  });
  const studio = new StudioService(db, catalog);
  updateSettings({ fluxEnabled: true }, db);
  return { db, studio, samples };
}

async function makeIllustration(db: Database, studio: StudioService, spriteId: string, suffix: string, data: Buffer, mock = false) {
  const { idea: entry, jobs } = studio.createIdea(spriteId, idea, `experiment-${suffix}`);
  const id = `ill_exp_${suffix}`;
  const file = await imageStorage.save(id, data);
  db.run(
    `INSERT INTO illustrations (id, job_id, idea_id, file, width, height, version, lineage_id, review_status, metadata, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, 'approved', ?, ?)`,
    id, jobs[0]!.id, entry.id, file.file, file.width, file.height, id, JSON.stringify({ mock }), now(),
  );
  return id;
}

afterEach(() => vi.unstubAllGlobals());

describe("PFI-010 · LoRA", () => {
  it("affianca baseline e LoRA senza passare pesi e trigger agli altri provider", async () => {
    const { db, studio } = await setup();
    const library = new LoraLibrary(db);
    const adapter = library.register({ name: "Paint", version: "v1", kind: "sprite-to-art", checkpoint: "base", trigger: "TFS-PNT",
      url: "https://v3.fal.media/weights.safetensors" });
    const flux = { checkpoint: "base", quality: "standard", adapters: [{ id: adapter.id, scale: 0.8 }] } as const;
    const configured = { ...flux, adapters: [...flux.adapters] };
    const result = studio.createIdea("1.2", { ...idea, providers: ["google", "openai", "flux"], flux: configured, compareFluxBaseline: true }, "compare-models");
    expect(result.jobs).toHaveLength(4);
    expect(result.jobs.filter((job) => job.provider !== "flux").map((job) => job.prompt)).toEqual([result.jobs[0]!.prompt, result.jobs[0]!.prompt]);
    expect(result.jobs.filter((job) => job.provider !== "flux").every((job) => job.flux === undefined &&
      !studio.repo.job(job.id).params.includes("safetensors"))).toBe(true);
    const baseline = result.jobs.find((job) => job.flux?.weights.length === 0);
    const adapted = result.jobs.find((job) => job.flux?.weights.length === 1);
    expect(baseline?.prompt).toBe(result.jobs[0]!.prompt);
    expect(adapted?.prompt).toContain("TFS-PNT");
    expect(adapted?.flux?.weights[0]).toMatchObject({ version: "v1", scale: 0.8 });
    expect(JSON.stringify(adapted)).not.toContain("safetensors");
    updateSettings({ fluxBudgetUsd: 0.01 }, db);
    expect(() => studio.createIdea("1.2", { ...idea, providers: "flux", flux: configured }, "budget-limit"))
      .toThrow(expect.objectContaining({ code: "flux_budget_exceeded" }));
    expect(() => studio.createIdea("1.2", { ...idea, providers: "flux", flux: { ...configured, checkpoint: "distilled" } }, "bad-checkpoint"))
      .toThrow(/incompatibile/i);
  });

  it("congela split senza contaminazione e invia training solo dopo conferma idempotente", async () => {
    const { db, studio, samples } = await setup();
    const upload = vi.fn(async (_file: File) => "https://v3.fal.media/dataset.zip");
    const submit = vi.fn(async () => ({ request_id: "fal-fixture" }));
    const status = vi.fn(async () => ({ status: "COMPLETED" }));
    const result = vi.fn(async () => ({ data: { lora_file: { url: "https://v3.fal.media/weights.safetensors" } } }));
    const service = new TrainingService(db, () => ({ storage: { upload }, queue: { submit, status, result } }) as unknown as FalClient);
    for (const [index, sample] of samples.entries()) {
      const { headId, bodyId, variant, shade } = sample;
      const id = await makeIllustration(db, studio, `${headId}.${bodyId}${variant}`, String(index), await image(index === 4 ? 160 : shade));
      service.include(id, "Author permission reference", `Turn the sprite into full art ${index}`);
    }
    const mock = await makeIllustration(db, studio, "1.2", "mock", await image(34), true);
    expect(() => service.include(mock, "permission")).toThrow(/reale approvata/);
    const dataset = await service.freeze("Snapshot");
    const manifest = service.manifest(dataset.id);
    expect(dataset.omittedDuplicates).toBe(1);
    expect(Object.values(dataset.counts).every((count) => count > 0)).toBe(true);
    expect(new Set(manifest.entries.filter(({ fusionId }) => fusionId === "1.2").map(({ split }) => split)).size).toBe(1);
    for (const [split, count] of Object.entries(dataset.counts)) {
      const archive = unzipSync(await fs.readFile(service.archivePath(dataset.id, split as keyof typeof dataset.counts)));
      expect(Object.keys(archive)).toHaveLength(count * 3);
    }
    const quote = service.quote({ datasetId: dataset.id, name: "Sprite", version: "v1", kind: "sprite-to-art", trigger: "TFS-PNT", steps: 1000 });
    expect(quote.estimateUsd).toBe(4.22);
    await expect(service.confirm(quote.id, 4.3)).rejects.toMatchObject({ code: "training_quote_changed" });
    expect(upload).not.toHaveBeenCalled();
    await Promise.all([service.confirm(quote.id, 4.22), service.confirm(quote.id, 4.22)]);
    expect(submit).toHaveBeenCalledTimes(1);
    const uploaded = unzipSync(new Uint8Array(await upload.mock.calls[0]![0].arrayBuffer()));
    expect(Object.keys(uploaded)).toHaveLength(dataset.counts.train * 3);
    expect(Object.keys(uploaded).filter((file) => file.endsWith(".txt")).every((file) => strFromU8(uploaded[file]!).startsWith("TFS-PNT"))).toBe(true);
    const trained = await service.refresh(quote.id);
    expect(trained.status).toBe("completed");
    expect(new LoraLibrary(db).list()[0]).toMatchObject({ id: trained.adapterId, datasetId: dataset.id, checkpoint: "base", trainingCostUsd: 4.22 });
  });

  it("riprende una richiesta fal già inviata e usa la dimensione 5:7", async () => {
    const submit = vi.fn(async (_endpoint: string, _input: unknown) => ({ request_id: "same-request" }));
    const result = vi.fn(async () => ({ data: { images: [{ url: "https://v3.fal.media/fixture.png" }] } }));
    const subscribeToStatus = vi.fn(async () => ({ status: "COMPLETED" }));
    const provider = new FalFluxProvider(() => ({ queue: { submit, result, subscribeToStatus } }) as unknown as FalClient);
    const png = await image(120);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array(png))));
    const saveRemoteId = vi.fn();
    const request = { prompt: "Sprite", images: [{ data: png, mimeType: "image/png", role: "sprite" }], seed: "test",
      signal: AbortSignal.timeout(1000), saveRemoteId, flux: { checkpoint: "distilled" as const, quality: "standard" as const, adapters: [], weights: [] } };
    await provider.generate(request);
    await provider.generate({ ...request, remoteId: "same-request" });
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit.mock.calls[0]?.[1]).toMatchObject({ input: { image_size: { width: 960, height: 1344 }, image_urls: [expect.stringMatching(/^data:image\/png;base64,/)] } });
    expect(saveRemoteId).toHaveBeenCalledWith("same-request");
  });
});

it("classifica l'esaurimento del credito e rimuove le credenziali dai messaggi", async () => {
  const response = new Response(JSON.stringify({ error: { code: "insufficient_quota", message: "Invalid billing for secret-fixture" } }), { status: 429 });
  const error = await toProviderError("OpenAI", response, "secret-fixture");
  expect(error.retryable).toBe(false);
  expect(error.message).not.toContain("secret-fixture");
});
