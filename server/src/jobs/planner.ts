import type { ArtConcept, ArtDirection, IdeaInput, ProviderChoice, ProviderId, VariantKind } from "../domain.js";
import { buildGenerationPrompt, cleanDirection, hasUserDirection } from "../prompts/builder.js";

export const MAX_QUANTITY = 4;

export interface PlannedGeneration {
  variant: VariantKind;
  provider: ProviderId;
  index: number;
  prompt: string;
  /** Parametri salvati con il job: servono per Regenerate e per la tracciabilità. */
  params: {
    direction: ArtDirection;
    concept: ArtConcept | null;
    lockedFeatures: string[];
  };
}

export function resolveProviders(choice: ProviderChoice): ProviderId[] {
  return Array.isArray(choice) ? [...new Set(choice)] : choice === "both" ? ["google", "openai"] : [choice];
}

/**
 * Determina le varianti effettive di un'idea.
 * - Modalità auto o nessuna indicazione utente: solo AI Creative.
 * - Modalità custom con indicazioni: le varianti richieste (default Creative + Guided).
 */
export function resolveVariants(input: Pick<IdeaInput, "mode" | "direction" | "variants">): VariantKind[] {
  if (input.mode === "auto" || !hasUserDirection(input.direction)) return ["creative"];
  const requested = input.variants.length ? input.variants : (["creative", "guided"] as VariantKind[]);
  return [...new Set(requested)];
}

/**
 * Espande un'idea in singole generazioni: varianti × provider × quantità.
 * Ogni generazione produce un'immagine. I provider ricevono lo stesso prompt
 * per la stessa variante e lo stesso indice.
 */
export function planGenerations(input: IdeaInput): PlannedGeneration[] {
  const quantity = Math.min(MAX_QUANTITY, Math.max(1, Math.floor(input.quantity)));
  const providers = resolveProviders(input.providers);
  const variants = resolveVariants(input);
  const direction = cleanDirection(input.direction);
  const concepts = input.autonomousConcepts ?? [];
  const lockedFeatures = input.lockedFeatures ?? [];

  const plan: PlannedGeneration[] = [];
  for (const variant of variants) {
    for (let index = 0; index < quantity; index++) {
      // La variante Creative non riceve mai le preferenze utente: solo concept autonomi, uno diverso per immagine.
      const concept = variant === "creative" && concepts.length ? concepts[index % concepts.length]! : null;
      const prompt = buildGenerationPrompt({
        variant,
        direction: variant === "guided" ? direction : undefined,
        lockedFeatures,
        autonomousConcept: concept ?? undefined,
      });
      for (const provider of providers) {
        plan.push({
          variant,
          provider,
          index,
          prompt,
          params: { direction: variant === "guided" ? direction : {}, concept, lockedFeatures },
        });
      }
    }
  }
  return plan;
}
