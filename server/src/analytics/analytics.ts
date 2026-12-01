import { getDb, json, now, type Database } from "../db/index.js";
import type { ProviderId, StudioAnalytics } from "../domain.js";
import { CatalogService } from "../catalog/catalogService.js";
import { config } from "../config.js";
import { readProviderBilling } from "./billing.js";
import { estimateUsageUsd } from "./pricing.js";

type Usage = StudioAnalytics["usage"][number];
const amount = (value: number | null | undefined) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;

export function startApiUsage(db: Database, id: string, provider: ProviderId, operation: Usage["operation"]) {
  db.run("INSERT OR IGNORE INTO api_usage (id, provider, operation, created_at) VALUES (?, ?, ?, ?)", id, provider, operation, now());
}

export function recordApiUsage(db: Database, id: string, cost: { actualCost?: number; costEstimate?: number | null; creditsUsed?: number }) {
  db.run(`UPDATE api_usage SET actual_cost = COALESCE(?, actual_cost), cost_estimate = COALESCE(?, cost_estimate),
          credits = COALESCE(?, credits) WHERE id = ?`, amount(cost.actualCost), amount(cost.costEstimate), amount(cost.creditsUsed), id);
}

export function preserveLegacyAnalysisUsage(db: Database, cacheKey: string) {
  const row = db.get<{ attempts: number; actualCost: number | null; costEstimate: number | null; usage: string | null; model: string; created_at: string }>(`
    SELECT a.attempts, a.model, a.created_at, json_extract(d.metadata, '$.actualCost') AS actualCost,
           json_extract(d.metadata, '$.costEstimate') AS costEstimate, json_extract(d.metadata, '$.usage') AS usage
    FROM sprite_analyses a LEFT JOIN sprite_analysis_details d USING (cache_key)
    WHERE a.cache_key = ? AND a.model NOT LIKE 'mock:%' AND COALESCE(json_extract(d.metadata, '$.mock'), 0) = 0
      AND json_extract(d.metadata, '$.usageId') IS NULL`, cacheKey);
  if (!row) return;
  const estimate = row.costEstimate ?? estimateUsageUsd("google", row.model, json.parse(row.usage, null), row.created_at) ?? config.google.pricePerAnalysis;
  for (let attempt = 1; attempt <= row.attempts; attempt++) {
    const savedResult = attempt === row.attempts;
    db.run(`INSERT OR IGNORE INTO api_usage (id, provider, operation, actual_cost, cost_estimate, created_at)
            VALUES (?, 'google', 'analysis', ?, ?, ?)`,
      `legacy-analysis:${cacheKey}:${attempt}`, savedResult ? row.actualCost : null, savedResult ? estimate : null, row.created_at);
  }
}

interface UsageRow {
  provider: ProviderId;
  operation: Usage["operation"];
  calls: number;
  actual: number | null;
  estimate: number | null;
  credits: number | null;
  model: string | null;
  tokens: string | null;
  createdAt: string;
}

function readUsage(db: Database): Usage[] {
  const rows = db.all<UsageRow>(`
    WITH images AS (
      SELECT j.provider, j.kind AS operation, 1 AS calls, json_extract(i.metadata, '$.actualCost') AS actual,
             COALESCE(json_extract(i.metadata, '$.costEstimate'), j.cost_estimate) AS estimate,
             json_extract(i.metadata, '$.creditsUsed') AS credits,
             COALESCE(json_extract(i.metadata, '$.raw.modelVersion'), json_extract(i.metadata, '$.model'), j.model) AS model,
             json_extract(i.metadata, '$.raw.usage') AS tokens, i.created_at AS createdAt,
             json_extract(i.metadata, '$.usageId') AS usageId
      FROM illustrations i JOIN jobs j ON i.job_id = j.id
      WHERE COALESCE(json_extract(i.metadata, '$.mock'), 0) = 0 AND j.model NOT LIKE 'mock:%'
    ), analyses AS (
      SELECT 'google' AS provider, 'analysis' AS operation, a.attempts AS calls,
             json_extract(d.metadata, '$.actualCost') AS actual, json_extract(d.metadata, '$.costEstimate') AS estimate,
             NULL AS credits, a.model, json_extract(d.metadata, '$.usage') AS tokens, a.created_at AS createdAt,
             json_extract(d.metadata, '$.usageId') AS usageId
      FROM sprite_analyses a LEFT JOIN sprite_analysis_details d USING (cache_key)
      WHERE a.model NOT LIKE 'mock:%' AND COALESCE(json_extract(d.metadata, '$.mock'), 0) = 0
    )
    SELECT u.provider, u.operation, 1 AS calls, u.actual_cost AS actual,
           COALESCE(u.cost_estimate, i.estimate, a.estimate) AS estimate, u.credits,
           COALESCE(i.model, a.model) AS model, COALESCE(i.tokens, a.tokens) AS tokens, u.created_at AS createdAt
    FROM api_usage u LEFT JOIN images i ON i.usageId = u.id LEFT JOIN analyses a ON a.usageId = u.id
    UNION ALL SELECT provider, operation, calls, actual, estimate, credits, model, tokens, createdAt FROM images WHERE usageId IS NULL
    UNION ALL SELECT provider, operation, calls, actual, estimate, credits, model, tokens, createdAt FROM analyses WHERE usageId IS NULL
    UNION ALL
    SELECT 'flux', 'training', 1, NULL, CASE WHEN status = 'completed' THEN estimate END, NULL, NULL, NULL, created_at
    FROM training_runs WHERE request_id IS NOT NULL OR status = 'uncertain'`);

  const groups = new Map<string, Usage>();
  for (const { provider, operation, calls, actual: rawActual, estimate: savedEstimate, credits: rawCredits, model, tokens, createdAt } of rows) {
    const key = `${provider}:${operation}`;
    const bucket = groups.get(key) ?? { provider, operation, calls: 0, actualUsd: null, estimatedUsd: null, credits: null, unknown: 0 };
    const actual = amount(rawActual);
    const credits = amount(rawCredits);
    const configured = provider === "openai" && model === config.openai.imageModel ? config.openai.pricePerImage
      : provider === "google" && operation === "analysis" && model ? config.google.pricePerAnalysis
      : provider === "google" && model === config.google.imageModel ? config.google.pricePerImage : null;
    const estimate = actual === null && credits === null
      ? amount(savedEstimate ?? estimateUsageUsd(provider, model, json.parse(tokens, null), createdAt) ?? configured) : null;
    bucket.calls += calls;
    if (actual !== null) bucket.actualUsd = (bucket.actualUsd ?? 0) + actual;
    if (estimate !== null) bucket.estimatedUsd = (bucket.estimatedUsd ?? 0) + estimate;
    if (credits !== null) bucket.credits = (bucket.credits ?? 0) + credits;
    bucket.unknown += calls - Number(actual !== null || estimate !== null || credits !== null);
    groups.set(key, bucket);
  }
  return [...groups.values()].sort((a, b) => a.provider.localeCompare(b.provider) || a.operation.localeCompare(b.operation));
}

export function readAnalytics(db: Database = getDb(), catalog = new CatalogService(db)): StudioAnalytics {
  const cards = db.get<{
    illustrations: number; originals: number; sprites: number; approved: number; rejected: number; pending: number;
  }>(`
    SELECT COUNT(*) AS illustrations, COUNT(*) FILTER (WHERE i.parent_id IS NULL) AS originals,
           COUNT(DISTINCT a.sprite_id) AS sprites, COUNT(*) FILTER (WHERE i.review_status = 'approved') AS approved,
           COUNT(*) FILTER (WHERE i.review_status = 'rejected') AS rejected,
           COUNT(*) FILTER (WHERE i.review_status = 'pending') AS pending
    FROM illustrations i JOIN ideas a ON a.id = i.idea_id`)!;
  const downloads = db.get<Pick<StudioAnalytics, "exports" | "exportedCards">>(
    "SELECT COUNT(*) AS exports, COUNT(DISTINCT illustration_id) AS exportedCards FROM card_exports",
  )!;
  const recent = db.all<Omit<StudioAnalytics["recentSprites"][number], "name"> & { headId: number; bodyId: number; source: string }>(`
    SELECT a.sprite_id AS spriteId, s.head_id AS headId, s.body_id AS bodyId, s.source,
           COUNT(*) AS illustrations, COUNT(*) FILTER (WHERE i.review_status = 'approved') AS approved, MAX(i.created_at) AS latest
    FROM illustrations i JOIN ideas a ON a.id = i.idea_id JOIN fusion_sprites s ON s.id = a.sprite_id
    GROUP BY a.sprite_id ORDER BY latest DESC, a.sprite_id LIMIT 20`);
  const { source, fusionSpriteCount } = catalog.info();
  const baseSprites = db.get<{ n: number }>("SELECT COUNT(*) AS n FROM pokemon WHERE source = ? AND sprite_file IS NOT NULL", source)?.n ?? 0;
  return {
    illustrations: cards.illustrations, originals: cards.originals, sprites: cards.sprites,
    catalogSprites: fusionSpriteCount, pokemonSprites: baseSprites,
    billing: readProviderBilling(db),
    reviews: { approved: cards.approved, rejected: cards.rejected, pending: cards.pending },
    ...downloads,
    recentSprites: recent.map(({ headId, bodyId, source, ...item }) => ({ ...item, name: catalog.getFusion(headId, bodyId, source).name })),
    usage: readUsage(db),
  };
}
