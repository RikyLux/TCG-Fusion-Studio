import fs from "node:fs";
import path from "node:path";
import express from "express";
import { CatalogService } from "./catalog/catalogService.js";
import { config } from "./config.js";
import { JobWorker } from "./jobs/worker.js";
import { providerStatuses } from "./providers/registry.js";
import { createApiRouter, errorHandler } from "./routes/api.js";
import { getSettings } from "./settings.js";

async function main() {
  const catalog = new CatalogService();
  const warnings = await catalog.ensureImported();
  warnings.forEach((w) => console.warn(`[catalogo] ${w}`));
  const info = catalog.info();
  console.log(`[catalogo] ${info.sourceLabel}: ${info.pokemonCount} Pokémon, ${info.fusionSpriteCount} sprite di fusione`);

  for (const p of providerStatuses(getSettings().fluxEnabled)) {
    console.log(`[provider] ${p.label}: ${p.enabled ? `configurato (${p.model})` : "disponibilità disattivata"}`);
  }

  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));
  app.use("/api", createApiRouter());
  app.use("/api", (_req, res) => res.status(404).json({ error: { code: "not_found", message: "Endpoint inesistente" } }));

  // In produzione il server serve anche la build del frontend.
  const webDist = path.join(config.projectRoot, "web", "dist");
  if (fs.existsSync(webDist)) {
    app.use(express.static(webDist));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(webDist, "index.html")));
  }
  app.use(errorHandler);

  app.listen(config.port, () => console.log(`[api] http://localhost:${config.port}`));

  if (config.workerMode === "inline") {
    const worker = new JobWorker();
    worker.start();
    const shutdown = () => void worker.stop().finally(() => process.exit(0));
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  } else {
    console.log("[worker] WORKER_MODE=separate: avvia `npm run worker -w server` in un altro terminale.");
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
