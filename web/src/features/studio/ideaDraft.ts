import type { ArtConcept, ArtDirection, FluxOptions, IdeaInput, IdeaMode, PixAIOptions, ProviderChoice, VariantKind } from "../../api/types";
import { newRequestKey, selectedProviders } from "../../lib/format";

/** Stato locale di un'idea nel configuratore, prima dell'invio. */
export interface IdeaDraft {
  key: string;
  title: string;
  mode: IdeaMode;
  direction: ArtDirection;
  variants: VariantKind[];
  providers: ProviderChoice;
  flux?: FluxOptions;
  compareFluxBaseline?: boolean;
  pixai?: PixAIOptions;
  quantity: number;
  /** Indici dei concept dell'analisi usati come concept autonomi in modalità auto. */
  autoConceptIndexes: number[];
  acceptedConflicts: string[];
  /** Stabile finché l'invio non va a buon fine: un doppio click non duplica l'idea. */
  requestKey: string;
  status: "draft" | "submitting" | "submitted" | "error";
  error?: string;
}

export function createDraft(defaults: { providers: ProviderChoice; quantity: number; flux?: FluxOptions }, patch: Partial<IdeaDraft> = {}): IdeaDraft {
  return {
    key: crypto.randomUUID(),
    title: "",
    mode: "custom",
    direction: {},
    variants: ["creative", "guided"],
    providers: defaults.providers,
    flux: defaults.flux,
    quantity: defaults.quantity,
    autoConceptIndexes: [],
    acceptedConflicts: [],
    requestKey: newRequestKey(),
    status: "draft",
    ...patch,
  };
}

export const hasDirection = (direction: ArtDirection) => Object.values(direction).some((v) => typeof v === "string" && v.trim() !== "");

/** Varianti effettive (stessa regola del backend): senza indicazioni resta solo AI Creative. */
export function effectiveVariants(draft: IdeaDraft): VariantKind[] {
  if (draft.mode === "auto" || !hasDirection(draft.direction)) return ["creative"];
  return draft.variants;
}

export function plannedJobCount(draft: IdeaDraft) {
  const providers = selectedProviders(draft.providers);
  const baseline = providers.includes("flux") && draft.compareFluxBaseline && draft.flux?.adapters.length ? 1 : 0;
  return effectiveVariants(draft).length * (providers.length + baseline) * draft.quantity;
}

export function toIdeaInput(draft: IdeaDraft, context: { concepts: ArtConcept[]; lockedFeatures: string[] }): IdeaInput {
  const autonomousConcepts =
    draft.mode === "auto" ? draft.autoConceptIndexes.map((i) => context.concepts[i]).filter((c): c is ArtConcept => !!c) : [];
  return {
    title: draft.title.trim() || undefined,
    mode: draft.mode,
    direction: draft.mode === "custom" ? draft.direction : {},
    variants: draft.variants,
    providers: draft.providers,
    flux: selectedProviders(draft.providers).includes("flux") ? draft.flux : undefined,
    compareFluxBaseline: draft.compareFluxBaseline,
    pixai: selectedProviders(draft.providers).includes("pixai") ? draft.pixai : undefined,
    quantity: draft.quantity,
    autonomousConcepts: autonomousConcepts.length ? autonomousConcepts : undefined,
    lockedFeatures: context.lockedFeatures.length ? context.lockedFeatures : undefined,
    acceptedConflicts: draft.acceptedConflicts,
  };
}
