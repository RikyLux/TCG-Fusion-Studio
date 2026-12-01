import type { ArtConcept, ArtDirection, PromptConflict, VariantKind } from "../domain.js";
import {
  CREATIVE_BLOCK,
  EDIT_TEMPLATE,
  GUIDED_BLOCK_FOOTER,
  GUIDED_BLOCK_HEADER,
  GUIDED_FIELDS,
  OUTPUT_CONSTRAINTS_BLOCK,
  REFERENCE_FIDELITY_BLOCK,
} from "./templates.js";

const MAX_FIELD_LENGTH = 400;
const MAX_EDIT_LENGTH = 1200;

/**
 * Normalizza un valore fornito dall'utente o dall'AI: lo tratta come dato.
 * Rimuove caratteri di controllo e sequenze di template, comprime gli spazi
 * e scarta valori vuoti o segnaposto ("undefined", "null", "n/a"...).
 */
export function sanitizeValue(value: unknown, max = MAX_FIELD_LENGTH): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ")
    .replace(/\{\{|\}\}/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
  if (!cleaned || /^(undefined|null|none|n\/?a|-+)$/i.test(cleaned)) return undefined;
  return cleaned;
}

export function cleanDirection(direction: ArtDirection | undefined): ArtDirection {
  const result: ArtDirection = {};
  for (const [key] of GUIDED_FIELDS) {
    const value = sanitizeValue(direction?.[key], key === "additionalDetails" ? 1000 : MAX_FIELD_LENGTH);
    if (value) result[key] = value;
  }
  return result;
}

export const hasUserDirection = (direction: ArtDirection | undefined) => Object.keys(cleanDirection(direction)).length > 0;

function fill(template: string, values: Record<string, string>) {
  return template
    .replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] ?? "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function lockedFeaturesBlock(features: string[] | undefined) {
  const items = (features ?? []).map((f) => sanitizeValue(f, 160)).filter(Boolean);
  if (items.length === 0) return "";
  return `Additional features observed on this specific sprite:\n${items.map((f) => `- ${f}`).join("\n")}\n`;
}

/** Blocco AI Creative: riceve SOLO il concept autonomo (derivato dall'analisi), mai le preferenze utente. */
export function buildCreativeBlock(concept?: ArtConcept) {
  let conceptText = "";
  if (concept) {
    const dir = cleanDirection(concept.direction);
    const details = GUIDED_FIELDS.filter(([key]) => dir[key]).map(([key, label]) => `${label}: ${dir[key]}`);
    conceptText = [
      `Suggested autonomous concept: ${sanitizeValue(concept.title, 60) ?? "Untitled"} — ${sanitizeValue(concept.summary, 240) ?? ""}`.trim(),
      ...details,
    ].join("\n");
  }
  return fill(CREATIVE_BLOCK, { optional_autonomous_concept: conceptText });
}

export function buildGuidedBlock(direction: ArtDirection) {
  const dir = cleanDirection(direction);
  const lines = GUIDED_FIELDS.filter(([key]) => dir[key]).map(([key, label]) => `${label}: ${dir[key]}`);
  return [GUIDED_BLOCK_HEADER, "", ...lines, "", GUIDED_BLOCK_FOOTER].join("\n").replace(/\n{3,}/g, "\n\n");
}

export interface GenerationPromptInput {
  variant: VariantKind;
  direction?: ArtDirection;
  lockedFeatures?: string[];
  autonomousConcept?: ArtConcept;
}

/**
 * Prompt C — generazione da sprite. Il testo non dipende dal provider:
 * OpenAI e Google ricevono esattamente lo stesso contenuto artistico.
 */
export function buildGenerationPrompt(input: GenerationPromptInput): string {
  const artDirection =
    input.variant === "creative" ? buildCreativeBlock(input.autonomousConcept) : buildGuidedBlock(input.direction ?? {});
  return [
    fill(REFERENCE_FIDELITY_BLOCK, { locked_features: lockedFeaturesBlock(input.lockedFeatures) }),
    artDirection,
    OUTPUT_CONSTRAINTS_BLOCK,
  ].join("\n\n");
}

/** Prompt D — modifica di una versione esistente. */
export function buildEditPrompt(instructions: string): string {
  const text = sanitizeValue(instructions, MAX_EDIT_LENGTH);
  if (!text) throw new Error("Le istruzioni di modifica sono obbligatorie.");
  return fill(EDIT_TEMPLATE, { edit_instructions: text });
}

export function withFluxAdapters(prompt: string, adapters: readonly { kind: "sprite-to-art" | "style"; trigger: string }[], editing = false) {
  const active = editing ? adapters.filter(({ kind }) => kind === "style") : adapters;
  const triggers = active.map(({ trigger }) => sanitizeValue(trigger, 80)).filter(Boolean);
  const spriteToArt = active.some(({ kind }) => kind === "sprite-to-art");
  return [
    prompt,
    triggers.join(" "),
    spriteToArt ? [
      "Transform the attached pixel-art creature sprite into a finished full-art illustration, following the learned sprite-to-art transformation.",
      "Preserve the creature's silhouette, anatomy, color placement, distinctive features and equipment. Avoid borrowing poses, designs or backgrounds from unrelated training examples.",
      "Follow the art direction above. Render with intentional composition, coherent lighting and a readable subject with room for important features in a vertical 5:7 illustration.",
      "Keep the composition free of card frames, text, logos and watermarks.",
    ].join("\n") : "",
  ].filter(Boolean).join("\n\n");
}

const CONFLICT_RULES: ReadonlyArray<{ id: string; pattern: RegExp; message: string; overridable: boolean }> = [
  {
    id: "format-landscape",
    pattern: /\b(landscape|horizontal|orizzontale|panoramic|panoramica|widescreen|16:9|4:3|square|quadrat[oa])\b/i,
    message: "Il formato richiesto contrasta con l'artwork verticale 5:7: l'export verrà adattato con bande di sfondo.",
    overridable: true,
  },
  {
    id: "format-crop",
    pattern: /\b(close[- ]?up|extreme close|primissimo piano|crop(ped)?|tagliat[oa]|only (the )?(head|face)|solo (la )?(testa|faccia))\b/i,
    message: "Un'inquadratura stretta rischia di tagliare parti importanti della creatura nella composizione 5:7.",
    overridable: true,
  },
  {
    id: "text-elements",
    pattern: /\b(text|testo|scritt[ae]|logo|watermark|signature|card frame|cornice della carta|lettering)\b/i,
    message: "Testi, loghi e cornici non sono ammessi nell'artwork full-art: rimuovi questa indicazione per procedere.",
    overridable: false,
  },
  {
    id: "fidelity-colors",
    pattern: /\b(change|cambia|different|divers[oi]|recolor|ricolora|shiny)\b.{0,30}\b(colou?rs?|color[ei]|palette)\b/i,
    message: "Cambiare i colori della creatura viola la fedeltà allo sprite di riferimento.",
    overridable: true,
  },
  {
    id: "fidelity-anatomy",
    pattern: /\b(redesign|ridisegna|extra (arms|legs|wings|heads)|add (wings|arms|legs|horns)|aggiungi (ali|braccia|zampe|corna)|humanoid|umanoide|gijinka)\b/i,
    message: "Modificare l'anatomia o ridisegnare la creatura viola la fedeltà allo sprite di riferimento.",
    overridable: true,
  },
];

/** Rileva conflitti tra indicazioni dell'utente e vincoli di fedeltà/formato, da mostrare prima dell'invio. */
export function detectConflicts(direction: ArtDirection): PromptConflict[] {
  const dir = cleanDirection(direction);
  const conflicts: PromptConflict[] = [];
  for (const [field] of GUIDED_FIELDS) {
    const value = dir[field];
    if (!value) continue;
    for (const rule of CONFLICT_RULES) {
      if (rule.pattern.test(value) && !conflicts.some((c) => c.id === rule.id)) {
        conflicts.push({ id: rule.id, field, message: rule.message, overridable: rule.overridable });
      }
    }
  }
  return conflicts;
}
