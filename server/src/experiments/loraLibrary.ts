import { getDb, json, type Database } from "../db/index.js";
import type { FluxCheckpoint, FluxOptions, LoraAdapter, LoraKind, LoraValidation } from "../domain.js";
import { AppError, badRequest, notFound } from "../lib/errors.js";
import { newId } from "../lib/ids.js";
import { getSettings } from "../settings.js";
import { config } from "../config.js";
import { isFalMedia } from "../providers/fal.js";
import { estimateFlux, type ResolvedFlux } from "./fluxConfig.js";

interface AdapterRow {
  id: string;
  name: string;
  version: string;
  kind: LoraKind;
  checkpoint: FluxCheckpoint;
  trigger: string;
  weights_url: string;
  dataset_id: string | null;
  cost_usd: number | null;
  validation: string | null;
}

function toAdapter(row: AdapterRow): LoraAdapter {
  const validation = json.parse<LoraValidation | null>(row.validation, null);
  return {
    id: row.id, name: row.name, version: row.version, kind: row.kind, checkpoint: row.checkpoint,
    trigger: row.trigger, datasetId: row.dataset_id, trainingCostUsd: row.cost_usd,
    validation, status: validation ? "ready" : "unvalidated",
  };
}

export class LoraLibrary {
  constructor(private readonly db: Database = getDb()) {}

  list() {
    return this.db.all<AdapterRow>("SELECT * FROM lora_adapters ORDER BY name, version").map(toAdapter);
  }

  private row(id: string) {
    const row = this.db.get<AdapterRow>("SELECT * FROM lora_adapters WHERE id = ?", id);
    if (!row) throw notFound(`Adattatore ${id}`);
    return row;
  }

  register(input: Pick<LoraAdapter, "name" | "version" | "kind" | "checkpoint" | "trigger"> & {
    url: string; datasetId?: string; cost?: number;
  }) {
    if (!isFalMedia(input.url)) throw badRequest("Indica un URL HTTPS dei pesi su fal.media.");
    if (this.db.get("SELECT id FROM lora_adapters WHERE name = ? AND version = ?", input.name, input.version)) {
      throw new AppError(409, "adapter_version_exists", "Questa versione dell'adattatore è già registrata.");
    }
    const id = newId("lora");
    this.db.run(
      `INSERT INTO lora_adapters (id, name, version, kind, checkpoint, trigger, weights_url, dataset_id, cost_usd)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, input.name, input.version, input.kind, input.checkpoint, input.trigger, input.url, input.datasetId ?? null, input.cost ?? null,
    );
    return toAdapter(this.row(id));
  }

  validate(id: string, validation: LoraValidation) {
    this.row(id);
    this.db.run("UPDATE lora_adapters SET validation = ? WHERE id = ?", json.stringify(validation), id);
    return toAdapter(this.row(id));
  }

  forGeneration(options: FluxOptions | undefined, jobs: number, compareBaseline = false) {
    const settings = getSettings(this.db);
    if (!settings.fluxEnabled || !config.fal.apiKey) throw badRequest("Abilita FLUX nelle Impostazioni e configura FAL_KEY.");
    const selection = options ?? settings.fluxDefaults;
    const weights = selection.adapters.map(({ id, scale }) => {
      const row = this.row(id);
      if (row.checkpoint !== selection.checkpoint) throw badRequest(`Adattatore incompatibile con il checkpoint: ${row.name}.`);
      return { id, scale, name: row.name, version: row.version, kind: row.kind, trigger: row.trigger, url: row.weights_url };
    });
    if (new Set(weights.map(({ kind }) => kind)).size !== weights.length) {
      throw badRequest("Seleziona al massimo un adattatore Sprite-to-Art e uno di stile.");
    }
    const baseline = compareBaseline && selection.adapters.length ? estimateFlux({ ...selection, adapters: [] }) : 0;
    const estimate = (estimateFlux(selection) + baseline) * jobs;
    if (estimate > settings.fluxBudgetUsd + Number.EPSILON) {
      throw new AppError(409, "flux_budget_exceeded", "La stima dei job FLUX supera il budget per richiesta.", {
        estimate, budget: settings.fluxBudgetUsd,
      });
    }
    return { ...selection, weights } satisfies ResolvedFlux;
  }
}
