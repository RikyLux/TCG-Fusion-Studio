import type { FusionSprite, JobStatus, ProviderChoice, ProviderId, ReviewStatus, VariantKind } from "../api/types";

/** Chiave di idempotenza generata dal client: lo stesso invio ripetuto non crea duplicati. */
export const newRequestKey = () => crypto.randomUUID();

export const providerLabel: Record<ProviderId, string> = { google: "Google", openai: "OpenAI", flux: "FLUX Klein", pixai: "PixAI" };
export const formatPixAICredits = (value: number) => `${value.toLocaleString("it-IT")} crediti PixAI`;
export const selectedProviders = (choice: ProviderChoice): ProviderId[] =>
  Array.isArray(choice) ? choice : choice === "both" ? ["google", "openai"] : [choice];
export const variantLabel: Record<VariantKind, string> = { creative: "AI Creative", guided: "User Guided" };

export const jobStatusLabel: Record<JobStatus, string> = {
  queued: "In coda",
  running: "In corso",
  completed: "Completato",
  failed: "Fallito",
  cancelled: "Annullato",
};

export const reviewLabel: Record<ReviewStatus, string> = {
  pending: "Da revisionare",
  approved: "Approvata",
  rejected: "Scartata",
};

export const formatCost = (value: number | null | undefined) =>
  value === null || value === undefined ? "n/d" : `$${value.toFixed(value < 0.1 ? 3 : 2)}`;

export const formatArtists = (artists: string[] | null) => (artists?.length ? artists.join(", ") : "Crediti non disponibili");

export const formatSpriteId = (id: string) => id.replace(/^fusiondex:/, "");

export function formatSpriteVariant(sprite: FusionSprite, first: boolean) {
  if (sprite.variant === "-auto") return "Automatico";
  if (sprite.source === "fusiondex" ? first : !sprite.variant) return "Principale";
  return sprite.variant ? `Variante ${sprite.variant.toUpperCase()}` : "Sprite senza suffisso";
}

export const pad3 = (n: number) => String(n).padStart(3, "0");

export function timeAgo(iso: string) {
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return "adesso";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min fa`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h fa`;
  return new Date(iso).toLocaleDateString("it-IT");
}
