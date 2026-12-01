import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, "..", "..");

function env(name: string, fallback?: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : fallback;
}

function envNumber(name: string, fallback: number): number {
  const raw = env(name);
  if (raw === undefined) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function envPrice(name: string): number | null {
  const raw = env(name);
  if (raw === undefined) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

const dataDir = path.resolve(projectRoot, env("DATA_DIR", "data")!);

/**
 * Configurazione letta esclusivamente da variabili d'ambiente lato server.
 * Le API key non vengono mai esposte al frontend: l'endpoint /api/settings
 * restituisce solo se una chiave è configurata, mai il suo valore.
 */
export const config = {
  port: envNumber("PORT", 8787),
  projectRoot,
  dataDir,
  dbFile: path.join(dataDir, "studio.sqlite"),
  imagesDir: path.join(dataDir, "images"),
  spritesDir: path.join(dataDir, "sprites"),

  /** "inline" avvia il worker nello stesso processo dell'API, "separate" lo lascia a `npm run worker`. */
  workerMode: env("WORKER_MODE", "inline") as "inline" | "separate",

  dataset: {
    /** Cartella locale con gli sprite importati da una copia del gioco (vedi README). */
    localPath: env("IF_DATASET_PATH"),
    fusionDexPath: path.resolve(projectRoot, env("IF_FUSIONDEX_PATH", "data/fusiondex")!),
  },

  openai: {
    apiKey: env("OPENAI_API_KEY"),
    baseUrl: env("OPENAI_BASE_URL", "https://api.openai.com/v1")!,
    imageModel: env("OPENAI_IMAGE_MODEL", "gpt-image-2.6-sunburst")!,
    imageSize: env("OPENAI_IMAGE_SIZE", "1024x1536")!,
    imageQuality: env("OPENAI_IMAGE_QUALITY"),
    pricePerImage: envPrice("OPENAI_PRICE_PER_IMAGE"),
  },

  google: {
    apiKey: env("GOOGLE_API_KEY") ?? env("GEMINI_API_KEY"),
    baseUrl: env("GOOGLE_BASE_URL", "https://generativelanguage.googleapis.com/v1beta")!,
    imageModel: env("GOOGLE_IMAGE_MODEL", "gemini-nano-banana-2.1")!,
    analysisModel: env("GOOGLE_ANALYSIS_MODEL", "gemini-flash-latest")!,
    aspectRatio: env("GOOGLE_ASPECT_RATIO", "3:4")!,
    imageSize: env("GOOGLE_IMAGE_SIZE"),
    pricePerImage: envPrice("GOOGLE_PRICE_PER_IMAGE"),
    pricePerAnalysis: envPrice("GOOGLE_PRICE_PER_ANALYSIS"),
  },

  fal: {
    apiKey: env("FAL_KEY"),
  },
  pixai: {
    apiKey: env("PIXAI_API_KEY"),
  },

  billing: {
    openaiAdminKey: env("OPENAI_ADMIN_KEY"),
    openaiProject: env("OPENAI_BILLING_PROJECT_ID"),
    openaiKeyId: env("OPENAI_BILLING_API_KEY_ID"),
    googleProject: env("GOOGLE_BILLING_PROJECT_ID"),
    googleTable: env("GOOGLE_BILLING_BIGQUERY_TABLE"),
    googleLocation: env("GOOGLE_BILLING_BIGQUERY_LOCATION"),
    googleServiceId: env("GOOGLE_BILLING_SERVICE_ID"),
    googleMaxBytes: env("GOOGLE_BILLING_MAX_BYTES", "1073741824")!,
  },

  mock: {
    enabled: process.env.NODE_ENV === "test",
    /** Probabilità (0–1) che un job mock fallisca: utile per verificare l'isolamento degli errori. */
    failureRate: envNumber("MOCK_FAILURE_RATE", 0),
    minDelayMs: envNumber("MOCK_MIN_DELAY_MS", 2500),
    maxDelayMs: envNumber("MOCK_MAX_DELAY_MS", 7000),
  },

  queue: {
    pollIntervalMs: envNumber("QUEUE_POLL_MS", 1000),
    jobTimeoutMs: envNumber("JOB_TIMEOUT_MS", 180_000),
    maxAttempts: envNumber("JOB_MAX_ATTEMPTS", 3),
  },
} as const;

export type AppConfig = typeof config;
