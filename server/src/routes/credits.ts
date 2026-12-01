import { json } from "../db/index.js";
import type { Fusion, FusionSprite } from "../domain.js";
import type { ExportResult } from "../images/export.js";
import type { IdeaRow, IllustrationRow, JobRow } from "../jobs/repository.js";

interface CreditsInput {
  fusion: Fusion;
  sprite: FusionSprite;
  idea: IdeaRow;
  job: JobRow;
  illustration: IllustrationRow;
  exportInfo: ExportResult;
}

/** File di testo allegato a ogni export: dati della fusione e crediti dello sprite originale. */
export function buildCreditsText({ fusion, sprite, idea, job, illustration, exportInfo }: CreditsInput): string {
  const metadata = json.parse<Record<string, unknown>>(illustration.metadata, {});
  const artists = sprite.artists?.length ? sprite.artists.join(", ") : "Non disponibili nella sorgente dati";
  const originalId = sprite.id.replace(/^fusiondex:/, "");
  const primary = sprite.source === "fusiondex" ? fusion.sprites[0]?.id === sprite.id : !sprite.variant;
  const variant = sprite.variant === "-auto" ? "sprite automatico" : primary ? "sprite principale"
    : sprite.variant ? `variante alternativa "${sprite.variant}"` : "sprite senza suffisso";
  const lines = [
    "TCG Fusion Studio — dati e crediti dell'illustrazione",
    "=".repeat(52),
    "",
    "FUSIONE",
    `  Nome:            ${fusion.name}`,
    `  Testa (head):    ${fusion.head.name} (#${fusion.head.id})`,
    `  Corpo (body):    ${fusion.body.name} (#${fusion.body.id})`,
    `  Sprite:          ${originalId} (${variant})`,
    "",
    "CREDITI SPRITE ORIGINALE",
    `  Artista/i:       ${artists}`,
    `  Sorgente:        ${sprite.source}`,
    "",
    "ILLUSTRAZIONE",
    `  ID:              ${illustration.id} — versione ${illustration.version}`,
    `  Idea:            ${idea.title}`,
    `  Modalità:        ${job.variant === "creative" ? "AI Creative" : "User Guided"} (${job.kind})`,
    `  Provider:        ${job.provider}${metadata.mock ? " — MOCK (immagine segnaposto, nessuna AI reale)" : ""}`,
    `  Modello:         ${String(metadata.model ?? job.model)}`,
    `  Versione prompt: ${job.prompt_version}`,
    `  Generata il:     ${illustration.created_at}`,
    `  Revisione:       ${illustration.review_status}`,
    "",
    "EXPORT",
    `  Formato:         PNG ${exportInfo.width} × ${exportInfo.height} px (5:7, 63,5 × 88,9 mm)`,
    `  Adattamento:     ${(exportInfo.paddingRatio * 100).toFixed(1)}% dell'area riempita con estensione di sfondo, nessun taglio o deformazione`,
    "",
    "PROMPT INVIATO",
    job.prompt,
    "",
  ];
  return lines.join("\r\n");
}
