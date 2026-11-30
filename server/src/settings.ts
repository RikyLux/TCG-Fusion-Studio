import { z } from "zod";
import { getDb, json, type Database } from "./db/index.js";
import type { Settings } from "./domain.js";

export const DEFAULT_SETTINGS: Settings = {
  defaultProvider: "google",
  defaultQuantity: 1,
  concurrency: 3,
  perProviderConcurrency: 2,
  exportWidth: 1500,
  exportBackground: "blur",
};

export const settingsSchema = z.object({
  defaultProvider: z.enum(["google", "openai", "both"]),
  defaultQuantity: z.number().int().min(1).max(4),
  concurrency: z.number().int().min(1).max(8),
  perProviderConcurrency: z.number().int().min(1).max(8),
  exportWidth: z.number().int().min(600).max(4000),
  exportBackground: z.enum(["blur", "solid"]),
});

const KEY = "app.settings";

export function getSettings(db: Database = getDb()): Settings {
  const stored = json.parse<Partial<Settings>>(db.get<{ value: string }>("SELECT value FROM settings WHERE key = ?", KEY)?.value, {});
  const merged = settingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...stored });
  return merged.success ? merged.data : DEFAULT_SETTINGS;
}

export function updateSettings(patch: unknown, db: Database = getDb()): Settings {
  const next = settingsSchema.parse({ ...getSettings(db), ...(patch as object) });
  db.run(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    KEY,
    json.stringify(next),
  );
  return next;
}
