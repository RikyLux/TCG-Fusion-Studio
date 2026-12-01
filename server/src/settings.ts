import { z } from "zod";
import { getDb, json, type Database } from "./db/index.js";
import type { Settings } from "./domain.js";
import { DEFAULT_FLUX, fluxOptionsSchema } from "./experiments/fluxConfig.js";

export const providerIdSchema = z.enum(["google", "openai", "flux", "pixai"]);
export const providerChoiceSchema = z.union([providerIdSchema, z.literal("both"), z.array(providerIdSchema).min(1).max(providerIdSchema.options.length)]);

export const DEFAULT_SETTINGS: Settings = {
  defaultProvider: "google",
  defaultQuantity: 1,
  concurrency: 3,
  perProviderConcurrency: 2,
  exportWidth: 1500,
  exportBackground: "blur",
  fluxEnabled: false,
  fluxBudgetUsd: 1,
  trainingBudgetUsd: 10,
  fluxDefaults: DEFAULT_FLUX,
};

export const settingsSchema = z.object({
  defaultProvider: providerChoiceSchema,
  defaultQuantity: z.number().int().min(1).max(4),
  concurrency: z.number().int().min(1).max(8),
  perProviderConcurrency: z.number().int().min(1).max(8),
  exportWidth: z.number().int().min(600).max(4000),
  exportBackground: z.enum(["blur", "solid"]),
  fluxEnabled: z.boolean(),
  fluxBudgetUsd: z.number().min(0.01).max(1000),
  trainingBudgetUsd: z.number().min(0.01).max(1000),
  fluxDefaults: fluxOptionsSchema,
});

const KEY = "app.settings";

export function getSettings(db: Database = getDb()): Settings {
  const stored = json.parse<Partial<Settings>>(db.get<{ value: string }>("SELECT value FROM settings WHERE key = ?", KEY)?.value, {});
  const merged = settingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...stored });
  return merged.success ? merged.data : DEFAULT_SETTINGS;
}

export function updateSettings(patch: unknown, db: Database = getDb()): Settings {
  const next = settingsSchema.parse({ ...getSettings(db), ...(patch as object) });
  if (!next.fluxEnabled) {
    if (next.defaultProvider === "flux") next.defaultProvider = "google";
    if (Array.isArray(next.defaultProvider)) {
      const active = next.defaultProvider.filter((provider) => provider !== "flux");
      next.defaultProvider = active.length ? active : "google";
    }
  }
  db.run(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    KEY,
    json.stringify(next),
  );
  return next;
}
