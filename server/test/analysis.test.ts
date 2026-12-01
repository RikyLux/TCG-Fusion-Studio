import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { SpriteAnalysisService, validateAnalysis } from "../src/analysis/spriteAnalysis.js";
import { readAnalytics } from "../src/analytics/analytics.js";
import { Database } from "../src/db/index.js";
import { MockAnalysisProvider } from "../src/providers/mock.js";
import type { AnalysisProvider } from "../src/providers/types.js";

let spriteFile: string;

beforeAll(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tfs-analysis-"));
  spriteFile = path.join(dir, "1.2.png");
  await sharp({ create: { width: 32, height: 32, channels: 4, background: { r: 200, g: 60, b: 60, alpha: 1 } } }).png().toFile(spriteFile);
});

const sprite = () => ({ id: "1.2", file: spriteFile });

class ScriptedProvider implements AnalysisProvider {
  readonly model = "test-model";
  readonly mock = true;
  calls = 0;
  constructor(private readonly responses: Array<string | Error>) {}
  async analyze() {
    const response = this.responses[Math.min(this.calls++, this.responses.length - 1)]!;
    if (response instanceof Error) throw response;
    return response;
  }
}

async function validResponse(count: number) {
  return new MockAnalysisProvider().analyze(
    { data: fs.readFileSync(spriteFile), mimeType: "image/png", role: "sprite" },
    `exactly ${count} items`,
    new AbortController().signal,
  );
}

describe("PFI-008 · analisi dello sprite", () => {
  it.each([1, 3, 5])("restituisce esattamente %i suggerimenti", async (count) => {
    const service = new SpriteAnalysisService(new Database(":memory:"), () => new MockAnalysisProvider());
    const result = await service.analyze(sprite(), count);
    expect(result.analysis.concepts).toHaveLength(count);
    expect(result.analysis.creature.lockedFeatures.length).toBeGreaterThanOrEqual(3);
  });

  it("rifiuta un numero di suggerimenti fuori dai limiti", async () => {
    const service = new SpriteAnalysisService(new Database(":memory:"), () => new MockAnalysisProvider());
    await expect(service.analyze(sprite(), 0)).rejects.toMatchObject({ code: "invalid_count" });
    await expect(service.analyze(sprite(), 6)).rejects.toMatchObject({ code: "invalid_count" });
  });

  it("ripete una volta in caso di JSON non valido e poi riesce", async () => {
    const provider = new ScriptedProvider(["not json at all", await validResponse(3)]);
    const service = new SpriteAnalysisService(new Database(":memory:"), () => provider);
    const result = await service.analyze(sprite(), 3);
    expect(provider.calls).toBe(2);
    expect(result.analysis.concepts).toHaveLength(3);
  });

  it("dopo il retry fallito passa al fallback manuale con errore esplicito", async () => {
    const provider = new ScriptedProvider(['{"creature": {}}', '{"concepts": []}']);
    const service = new SpriteAnalysisService(new Database(":memory:"), () => provider);
    await expect(service.analyze(sprite(), 3)).rejects.toMatchObject({ code: "analysis_failed", status: 502 });
    expect(provider.calls).toBe(2);
  });

  it("gestisce un'analisi fallita lato provider", async () => {
    const provider = new ScriptedProvider([new Error("network down")]);
    const service = new SpriteAnalysisService(new Database(":memory:"), () => provider);
    await expect(service.analyze(sprite(), 1)).rejects.toMatchObject({ code: "analysis_failed" });
  });

  it("rifiuta un numero di concept diverso da quello richiesto", async () => {
    const twoConcepts = await validResponse(2);
    expect(() => validateAnalysis(twoConcepts, 3)).toThrow(/esattamente 3/);
  });

  it("accetta JSON racchiuso in un blocco markdown", async () => {
    const raw = "```json\n" + (await validResponse(1)) + "\n```";
    expect(validateAnalysis(raw, 1).concepts).toHaveLength(1);
  });

  it("conserva le ambiguità segnalate per uno sprite poco leggibile", async () => {
    const parsed = JSON.parse(await validResponse(1));
    parsed.creature.ambiguities = ["Cannot tell whether the appendage is a tail or a wing"];
    expect(validateAnalysis(JSON.stringify(parsed), 1).creature.ambiguities).toHaveLength(1);
  });

  it("usa la cache: nessuna nuova analisi per lo stesso sprite e numero di concept", async () => {
    const provider = new ScriptedProvider([await validResponse(2)]);
    const service = new SpriteAnalysisService(new Database(":memory:"), () => provider);
    const first = await service.analyze(sprite(), 2);
    const second = await service.analyze(sprite(), 2);
    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
    expect(provider.calls).toBe(1);
    await service.analyze(sprite(), 2, { refresh: true });
    expect(provider.calls).toBe(2);
  });

  it("somma lo storico, il retry e il refresh senza contare la cache due volte", async () => {
    const db = new Database(":memory:");
    const valid = await validResponse(1);
    const model = "test-real-analysis";
    const service = new SpriteAnalysisService(db, () => ({
      model, mock: false, analyze: async () => ({ text: valid, costEstimate: 0.02 }),
    }));
    await service.analyze(sprite(), 1);
    db.run("DELETE FROM api_usage");
    db.run("UPDATE sprite_analysis_details SET metadata = ?",
      JSON.stringify({ actualCost: 0.03, costEstimate: 0.01 }));
    db.run("UPDATE sprite_analyses SET attempts = 2");
    expect((await service.analyze(sprite(), 1)).cached).toBe(true);
    await service.analyze(sprite(), 1, { refresh: true });
    expect(readAnalytics(db).usage).toEqual([
      { provider: "google", operation: "analysis", calls: 3, actualUsd: 0.03, estimatedUsd: 0.02, credits: null, unknown: 1 },
    ]);
  });
});
