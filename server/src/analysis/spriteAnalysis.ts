import fs from "node:fs/promises";
import { z } from "zod";
import { preserveLegacyAnalysisUsage, recordApiUsage, startApiUsage } from "../analytics/analytics.js";
import { config } from "../config.js";
import { getDb, json, now, type Database } from "../db/index.js";
import type { SpriteAnalysis, SpriteAnalysisResult } from "../domain.js";
import { AppError, ProviderError } from "../lib/errors.js";
import { hash, newId } from "../lib/ids.js";
import { ANALYSIS_PROMPT_VERSION, ANALYSIS_TEMPLATE } from "../prompts/templates.js";
import { getAnalysisProvider } from "../providers/registry.js";
import type { AnalysisProvider } from "../providers/types.js";

export const MIN_CONCEPTS = 1;
export const MAX_CONCEPTS = 5;
const ANALYSIS_TIMEOUT_MS = 60_000;

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).optional();

const directionSchema = z.object({
  style: optionalText(200),
  medium: optionalText(200),
  background: optionalText(300),
  scene: optionalText(300),
  pose: optionalText(200),
  camera: optionalText(200),
  composition: optionalText(300),
  lighting: optionalText(200),
  mood: optionalText(200),
  environmentPalette: optionalText(200),
});

const conceptSchema = z.object({
  title: text(60),
  summary: text(240),
  direction: directionSchema,
});

export function analysisSchema(count: number) {
  return z.object({
    creature: z.object({
      description: text(400),
      lockedFeatures: z.array(text(160)).min(3).max(10),
      palette: z.array(text(40)).min(1).max(8),
      ambiguities: z.array(text(200)).max(5).default([]),
    }),
    concepts: z.array(conceptSchema).length(count, `Attesi esattamente ${count} concept`),
  });
}

/** Estrae il JSON anche se il modello lo racchiude in un blocco ```json. */
export function extractJson(raw: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  const candidate = (fenced?.[1] ?? raw).trim();
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Nessun oggetto JSON nella risposta");
  return JSON.parse(candidate.slice(start, end + 1));
}

export function validateAnalysis(raw: string, count: number): SpriteAnalysis {
  const parsed = analysisSchema(count).safeParse(extractJson(raw));
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".") || "root"}: ${i.message}`);
    throw new Error(`JSON non valido — ${issues.join("; ")}`);
  }
  return parsed.data as SpriteAnalysis;
}

interface CachedRow {
  result: string;
  model: string;
  prompt_version: string;
  metadata: string | null;
}

/**
 * Analisi AI dello sprite (PFI-008). Il risultato è cache-ato per contenuto dello sprite,
 * numero di concept, modello e versione del prompt: non viene ripetuta per ogni provider.
 */
export class SpriteAnalysisService {
  private readonly pending = new Map<string, Promise<SpriteAnalysisResult>>();
  constructor(
    private readonly db: Database = getDb(),
    private readonly provider: () => AnalysisProvider = getAnalysisProvider,
  ) {}

  async analyze(sprite: { id: string; file: string }, count: number, options: { refresh?: boolean } = {}): Promise<SpriteAnalysisResult> {
    if (!Number.isInteger(count) || count < MIN_CONCEPTS || count > MAX_CONCEPTS) {
      throw new AppError(400, "invalid_count", `Il numero di suggerimenti deve essere tra ${MIN_CONCEPTS} e ${MAX_CONCEPTS}.`);
    }
    const provider = this.provider();
    if (!provider.mock && this.provider === getAnalysisProvider && !config.google.apiKey) {
      throw new AppError(503, "analysis_unavailable", "Configura GOOGLE_API_KEY oppure inserisci le indicazioni artistiche manualmente.");
    }
    const image = await fs.readFile(sprite.file);
    const cacheKey = hash(image.toString("base64"), count, ANALYSIS_PROMPT_VERSION, provider.model);

    if (!options.refresh) {
      const cached = this.db.get<CachedRow>(
        `SELECT a.result, a.model, a.prompt_version, d.metadata FROM sprite_analyses a
         LEFT JOIN sprite_analysis_details d USING(cache_key) WHERE a.cache_key = ?`, cacheKey,
      );
      if (cached) {
        const { costEstimate, actualCost } = json.parse<Pick<SpriteAnalysisResult, "costEstimate" | "actualCost">>(cached.metadata, {});
        return {
          analysis: json.parse<SpriteAnalysis>(cached.result, { creature: { description: "", lockedFeatures: [], palette: [], ambiguities: [] }, concepts: [] }),
          model: cached.model,
          promptVersion: cached.prompt_version,
          cached: true,
          mock: provider.mock,
          costEstimate,
          actualCost,
        };
      }
    }

    const active = this.pending.get(cacheKey);
    if (active) return active;
    const result = this.analyzeRemote(sprite.id, image, count, cacheKey, provider).finally(() => this.pending.delete(cacheKey));
    this.pending.set(cacheKey, result);
    return result;
  }

  private async analyzeRemote(spriteId: string, image: Buffer, count: number, cacheKey: string, provider: AnalysisProvider): Promise<SpriteAnalysisResult> {
    const prompt = ANALYSIS_TEMPLATE.replace("{{count}}", String(count));
    const errors: string[] = [];
    // Un tentativo + un retry controllato in caso di output non valido; poi fallback manuale.
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const usageId = provider.mock ? undefined : newId("api");
        if (usageId) startApiUsage(this.db, usageId, "google", "analysis");
        const raw = await provider.analyze({ data: image, mimeType: "image/png", role: "fusion-sprite" }, prompt, AbortSignal.timeout(ANALYSIS_TIMEOUT_MS));
        const { text, model = provider.model, usage, costEstimate, actualCost } = typeof raw === "string" ? { text: raw } : raw;
        if (usageId) recordApiUsage(this.db, usageId, { costEstimate, actualCost });
        const analysis = validateAnalysis(text, count);
        this.db.transaction(() => {
          preserveLegacyAnalysisUsage(this.db, cacheKey);
          this.db.run(
            `INSERT INTO sprite_analyses (id, cache_key, sprite_id, model, prompt_version, concept_count, result, attempts, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(cache_key) DO UPDATE SET model = excluded.model, result = excluded.result, attempts = excluded.attempts,
               created_at = excluded.created_at`,
            newId("ana"), cacheKey, spriteId, model, ANALYSIS_PROMPT_VERSION, count, json.stringify(analysis), attempt, now(),
          );
          this.db.run(
            `INSERT INTO sprite_analysis_details VALUES (?, ?) ON CONFLICT(cache_key) DO UPDATE SET metadata = excluded.metadata`,
            cacheKey, json.stringify({ spriteId, imageHash: hash(image.toString("base64")), requestedModel: provider.model,
              prompt, usage, costEstimate, actualCost, usageId, mock: provider.mock }),
          );
        });
        return { analysis, model, promptVersion: ANALYSIS_PROMPT_VERSION, cached: false, mock: provider.mock, costEstimate, actualCost };
      } catch (error) {
        errors.push((error as Error).message);
        if (error instanceof ProviderError && !error.retryable) break;
      }
    }
    throw new AppError(
      502,
      "analysis_failed",
      "Analisi dello sprite non riuscita. Puoi comunque compilare le indicazioni artistiche manualmente.",
      { errors },
    );
  }
}
