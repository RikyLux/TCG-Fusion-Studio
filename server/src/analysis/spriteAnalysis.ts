import fs from "node:fs/promises";
import { z } from "zod";
import { getDb, json, now, type Database } from "../db/index.js";
import type { SpriteAnalysis, SpriteAnalysisResult } from "../domain.js";
import { AppError } from "../lib/errors.js";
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
}

/**
 * Analisi AI dello sprite (PFI-008). Il risultato è cache-ato per contenuto dello sprite,
 * numero di concept, modello e versione del prompt: non viene ripetuta per ogni provider.
 */
export class SpriteAnalysisService {
  constructor(
    private readonly db: Database = getDb(),
    private readonly provider: () => AnalysisProvider = getAnalysisProvider,
  ) {}

  async analyze(sprite: { id: string; file: string }, count: number, options: { refresh?: boolean } = {}): Promise<SpriteAnalysisResult> {
    if (!Number.isInteger(count) || count < MIN_CONCEPTS || count > MAX_CONCEPTS) {
      throw new AppError(400, "invalid_count", `Il numero di suggerimenti deve essere tra ${MIN_CONCEPTS} e ${MAX_CONCEPTS}.`);
    }
    const provider = this.provider();
    const image = await fs.readFile(sprite.file);
    const cacheKey = hash(image.toString("base64"), count, ANALYSIS_PROMPT_VERSION, provider.model);

    if (!options.refresh) {
      const cached = this.db.get<CachedRow>("SELECT result, model, prompt_version FROM sprite_analyses WHERE cache_key = ?", cacheKey);
      if (cached) {
        return {
          analysis: json.parse<SpriteAnalysis>(cached.result, { creature: { description: "", lockedFeatures: [], palette: [], ambiguities: [] }, concepts: [] }),
          model: cached.model,
          promptVersion: cached.prompt_version,
          cached: true,
          mock: provider.mock,
        };
      }
    }

    const prompt = ANALYSIS_TEMPLATE.replace("{{count}}", String(count));
    const errors: string[] = [];
    // Un tentativo + un retry controllato in caso di output non valido; poi fallback manuale.
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const raw = await provider.analyze({ data: image, mimeType: "image/png", role: "fusion-sprite" }, prompt, AbortSignal.timeout(ANALYSIS_TIMEOUT_MS));
        const analysis = validateAnalysis(raw, count);
        this.db.run(
          `INSERT INTO sprite_analyses (id, cache_key, sprite_id, model, prompt_version, concept_count, result, attempts, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(cache_key) DO UPDATE SET result = excluded.result, attempts = excluded.attempts, created_at = excluded.created_at`,
          newId("ana"), cacheKey, sprite.id, provider.model, ANALYSIS_PROMPT_VERSION, count, json.stringify(analysis), attempt, now(),
        );
        return { analysis, model: provider.model, promptVersion: ANALYSIS_PROMPT_VERSION, cached: false, mock: provider.mock };
      } catch (error) {
        errors.push((error as Error).message);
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
