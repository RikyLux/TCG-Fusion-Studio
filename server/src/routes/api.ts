import { Router, type NextFunction, type Request, type Response } from "express";
import { zipSync, strToU8 } from "fflate";
import { z, ZodError } from "zod";
import { SpriteAnalysisService } from "../analysis/spriteAnalysis.js";
import { readAnalytics } from "../analytics/analytics.js";
import { syncProviderBilling } from "../analytics/billing.js";
import { CatalogService } from "../catalog/catalogService.js";
import type { ExportPreview, IdeaInput, JobStatus, SettingsResponse } from "../domain.js";
import { exportCardArt } from "../images/export.js";
import { TrainingService } from "../experiments/training.js";
import { LoraLibrary } from "../experiments/loraLibrary.js";
import { checkpointSchema, fluxOptionsSchema, loraKindSchema } from "../experiments/fluxConfig.js";
import { imageStorage } from "../images/storage.js";
import { StudioService } from "../jobs/studioService.js";
import { AppError } from "../lib/errors.js";
import { providerStatuses } from "../providers/registry.js";
import { getSettings, providerChoiceSchema, updateSettings } from "../settings.js";
import { buildCreditsText } from "./credits.js";
import { analysisSchema, createIdeaSchema, editSchema, ideaInputSchema, regenerateSchema, reviewSchema } from "./schemas.js";

type Handler = (req: Request, res: Response) => unknown;

/** Wrapper che inoltra eccezioni sync/async al middleware d'errore. */
const handle = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  Promise.resolve()
    .then(() => fn(req, res))
    .then((result) => {
      if (result !== undefined && !res.headersSent) res.json(result);
    })
    .catch(next);
};

const intParam = (value: unknown, name: string) => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) throw new AppError(400, "bad_request", `Parametro ${name} non valido`);
  return parsed;
};
const optionalInt = (value: unknown) => (value === undefined || value === "" ? undefined : Number(value));
const param = (req: Request, name: string) => String(req.params[name]);

export function createApiRouter() {
  const router = Router();
  const catalog = new CatalogService();
  const studio = new StudioService();
  const analysis = new SpriteAnalysisService();
  const training = new TrainingService();
  const loras = new LoraLibrary();

  router.get("/health", handle(() => ({ ok: true })));

  // --- Catalogo (PFI-001) -------------------------------------------------
  router.get("/catalog/info", handle(() => catalog.info()));
  router.get("/catalog/pokemon", handle(() => catalog.listPokemonForSearch()));
  router.get("/catalog/pokemon/:id/partners", handle((req) => catalog.fusionPartners(
    z.enum(["head", "body"]).parse(req.query.side), intParam(req.params.id, "id"),
  )));
  router.get(
    "/catalog/pokemon/:id/sprite",
    handle((req, res) => res.sendFile(catalog.pokemonSpriteFile(
      intParam(req.params.id, "id"), typeof req.query.source === "string" ? req.query.source : undefined,
    ), { maxAge: "7d" })),
  );
  router.get(
    "/catalog/sprites/:id/image",
    handle((req, res) => res.sendFile(catalog.getSprite(param(req, "id")).file, { maxAge: "7d" })),
  );

  // --- Fusion Explorer (PFI-002) -------------------------------------------
  const randomOptions = (req: Request) => {
    const excludeHead = optionalInt(req.query.excludeHead);
    const excludeBody = optionalInt(req.query.excludeBody);
    return [
      { headId: optionalInt(req.query.headId), bodyId: optionalInt(req.query.bodyId) },
      excludeHead !== undefined && excludeBody !== undefined ? { headId: excludeHead, bodyId: excludeBody } : undefined,
      req.query.customOnly === "true",
    ] as const;
  };
  router.get("/fusions/random", handle((req) => catalog.randomAvailable(...randomOptions(req))));
  router.get("/fusions/random/batch", handle((req) => catalog.randomBatch(...randomOptions(req))));
  router.get(
    "/fusions/:headId/:bodyId",
    handle((req) => catalog.resolveFusion(intParam(req.params.headId, "headId"), intParam(req.params.bodyId, "bodyId"))),
  );
  router.get("/sprites/:id/fusion", handle((req) => catalog.resolveSpriteFusion(param(req, "id"))));

  // --- Analisi e prompt (PFI-003 / PFI-008) --------------------------------
  router.post(
    "/analysis",
    handle(async (req) => {
      const body = analysisSchema.parse(req.body);
      return analysis.analyze(catalog.getSprite(body.spriteId), body.count, { refresh: body.refresh });
    }),
  );
  router.post("/prompts/preview", handle((req) => studio.previewPrompts(ideaInputSchema.parse(req.body) as IdeaInput)));

  // --- Idee e coda (PFI-003 / PFI-004) -------------------------------------
  router.post(
    "/ideas",
    handle((req, res) => {
      const body = createIdeaSchema.parse(req.body);
      const result = studio.createIdea(body.spriteId, body.idea as IdeaInput, body.requestKey);
      res.status(result.duplicate ? 200 : 201);
      return result;
    }),
  );
  router.get("/jobs/summary", handle(() => studio.repo.summary()));
  router.get(
    "/jobs",
    handle((req) => {
      const status = z.enum(["queued", "running", "completed", "failed", "cancelled"]).optional().parse(req.query.status || undefined);
      return studio.repo.listJobs({ status: status as JobStatus | undefined });
    }),
  );
  router.post("/jobs/:id/cancel", handle((req) => studio.cancelJob(param(req, "id"))));
  router.post("/jobs/:id/retry", handle((req) => studio.retryJob(param(req, "id"))));

  // --- Galleria e revisione (PFI-005) --------------------------------------
  router.get("/gallery", handle(() => studio.gallery()));
  router.get("/analytics", handle(() => readAnalytics(studio.repo.db, catalog)));
  router.post("/analytics/billing/:provider", handle((req) => syncProviderBilling(studio.repo.db,
    z.enum(["google", "openai"]).parse(req.params.provider))));
  router.get(
    "/illustrations/:id/image",
    handle((req, res) => res.sendFile(imageStorage.resolve(studio.repo.illustration(param(req, "id")).file), { maxAge: "30d" })),
  );
  router.post("/illustrations/:id/review", handle((req) => studio.review(param(req, "id"), reviewSchema.parse(req.body).status)));
  router.post(
    "/illustrations/:id/edit",
    handle((req, res) => {
      const body = editSchema.parse(req.body);
      res.status(202);
      return studio.editIllustration(param(req, "id"), body.instructions, body.requestKey, body.provider, body.pixai);
    }),
  );
  router.post(
    "/illustrations/:id/regenerate",
    handle((req, res) => {
      const body = regenerateSchema.parse(req.body);
      res.status(202);
      return studio.regenerateIllustration(param(req, "id"), body, body.requestKey);
    }),
  );

  // --- Export ---------------------------------------------------------------
  const renderExport = async (id: string, width?: number) => {
    const illustration = studio.repo.illustration(id);
    const settings = getSettings();
    const source = await imageStorage.read(illustration.file);
    return { illustration, result: await exportCardArt(source, { width: width ?? settings.exportWidth, background: settings.exportBackground }) };
  };

  router.get(
    "/illustrations/:id/export/info",
    handle(async (req): Promise<ExportPreview> => {
      const { result } = await renderExport(param(req, "id"));
      return {
        width: result.width,
        height: result.height,
        paddingRatio: result.paddingRatio,
        needsReview: result.needsReview,
        previewUrl: `/api/illustrations/${param(req, "id")}/export/preview.png`,
      };
    }),
  );
  router.get(
    "/illustrations/:id/export/preview.png",
    handle(async (req, res) => {
      const { result } = await renderExport(param(req, "id"), 600);
      res.type("png").send(result.data);
    }),
  );
  router.get(
    "/illustrations/:id/export",
    handle(async (req, res) => {
      const id = param(req, "id");
      if (studio.repo.illustration(id).review_status !== "approved") {
        throw new AppError(409, "review_required", "Approva l'illustrazione prima di scaricare l'export.");
      }
      const { illustration, result } = await renderExport(id);
      const job = studio.repo.job(illustration.job_id);
      const idea = studio.repo.idea(illustration.idea_id);
      const sprite = catalog.getSprite(idea.sprite_id);
      const fusion = catalog.getFusion(idea.head_id, idea.body_id, sprite.source);
      const baseName = `${fusion.name.replace(/[^\w-]+/g, "_")}_${sprite.id.replace(/^fusiondex:/, "")}_v${illustration.version}_${illustration.id.slice(-6)}`;
      const credits = buildCreditsText({ fusion, sprite, idea, job, illustration, exportInfo: result });
      const zip = zipSync({
        [`${baseName}.png`]: [new Uint8Array(result.data), { level: 0 }],
        [`${baseName}_crediti.txt`]: strToU8(credits),
      });
      studio.repo.db.run("INSERT INTO card_exports (illustration_id) VALUES (?)", id);
      res.setHeader("Content-Disposition", `attachment; filename="${baseName}.zip"`);
      res.type("application/zip").send(Buffer.from(zip));
    }),
  );

  // --- Impostazioni --------------------------------------------------------
  router.get("/settings", handle((): SettingsResponse => {
    const settings = getSettings();
    return { settings, providers: providerStatuses(settings.fluxEnabled), catalog: catalog.info() };
  }));
  router.put("/settings", handle((req) => updateSettings(req.body)));

  const adapterFields = z.object({
    name: z.string().trim().min(1).max(80),
    version: z.string().trim().min(1).max(40),
    kind: loraKindSchema,
    trigger: z.string().trim().max(80),
  });
  router.get("/experiments", handle(() => training.state()));
  router.get("/experiments/adapters", handle(() => loras.list()));
  router.post("/experiments/adapters", handle((req) => loras.register(
    adapterFields.extend({ checkpoint: checkpointSchema, url: z.string().url() }).parse(req.body),
  )));
  router.put("/experiments/adapters/:id/validation", handle((req) => {
    const score = z.number().int().min(1).max(5);
    return loras.validate(param(req, "id"), z.object({
      fidelity: score, style: score, variety: score,
      reviewSeconds: z.number().int().min(0).max(86_400), approvedCostUsd: z.number().min(0).max(1000),
      notes: z.string().trim().max(1500),
    }).parse(req.body));
  }));
  router.put("/experiments/samples/:id", handle((req) => {
    const { permission, instruction } = z.object({
      permission: z.string().trim().min(1).max(500), instruction: z.string().trim().max(1000).optional(),
    }).parse(req.body);
    training.include(param(req, "id"), permission, instruction);
    return { ok: true };
  }));
  router.delete("/experiments/samples/:id", handle((req) => {
    training.exclude(param(req, "id"));
    return { ok: true };
  }));
  router.post("/experiments/datasets", handle((req) => training.freeze(z.object({ name: z.string().trim().min(1).max(100) }).parse(req.body).name)));
  router.get("/experiments/datasets/:id/manifest", handle((req) => training.manifest(param(req, "id"))));
  router.get("/experiments/datasets/:id/benchmark", handle((req) => training.benchmarkSamples(param(req, "id"))));
  router.post("/experiments/datasets/:id/benchmark", handle((req) => training.benchmark(param(req, "id"), z.object({
    illustrationId: z.string().min(1).max(64), providers: providerChoiceSchema, flux: fluxOptionsSchema.optional(),
    requestKey: z.string().min(8).max(100),
  }).parse(req.body))));
  router.get("/experiments/datasets/:id/archive/:split", handle((req, res) => {
    const split = z.enum(["train", "validation", "test"]).parse(param(req, "split"));
    const id = param(req, "id");
    res.download(training.archivePath(id, split), `${id}-${split}.zip`);
  }));
  router.post("/experiments/quotes", handle((req) => training.quote(adapterFields.extend({
    datasetId: z.string().min(1).max(64), steps: z.number().int().min(100).max(5000),
  }).parse(req.body))));
  router.post("/experiments/runs/:id/confirm", handle((req) => training.confirm(param(req, "id"),
    z.object({ estimateUsd: z.number().positive() }).parse(req.body).estimateUsd)));
  router.get("/experiments/runs/:id", handle((req) => training.refresh(param(req, "id"))));

  return router;
}

/** Errori uniformi: { error: { code, message, details } }. */
export function errorHandler(error: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (error instanceof ZodError) {
    res.status(400).json({ error: { code: "validation_error", message: "Dati non validi", details: error.issues } });
    return;
  }
  if (error instanceof AppError) {
    res.status(error.status).json({ error: { code: error.code, message: error.message, details: error.details } });
    return;
  }
  console.error(error);
  res.status(500).json({ error: { code: "internal_error", message: "Errore interno del server" } });
}
