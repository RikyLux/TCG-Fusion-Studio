import type { PixAIOptions, ProviderCapabilities, ProviderId } from "../domain.js";
import type { ResolvedFlux } from "../experiments/fluxConfig.js";

export interface ImageInput {
  data: Buffer;
  mimeType: string;
  /** Ruolo descrittivo, usato nei log e nei metadati (es. "fusion-sprite", "previous-version"). */
  role: string;
}

export interface ImageRequest {
  prompt: string;
  /** Immagini di riferimento in ordine: l'ordine corrisponde a "image 1", "image 2" nel prompt. */
  images: ImageInput[];
  signal: AbortSignal;
  /** Seme per le implementazioni mock (risultati riproducibili). */
  seed: string;
  flux?: ResolvedFlux;
  pixai?: PixAIOptions;
  remoteId?: string;
  saveRemoteId?: (id: string | null) => void;
  onSubmit?: () => void;
  onUsage?: (result: Pick<ImageResult, "creditsUsed" | "actualCost" | "costEstimate">, generated: boolean) => void;
}

export interface ImageResult {
  data: Buffer;
  mimeType: string;
  model: string;
  /** Costo effettivo se restituito dal provider, altrimenti undefined. */
  actualCost?: number;
  costEstimate?: number;
  creditsUsed?: number;
  raw?: Record<string, unknown>;
}

/**
 * Adapter verso un servizio di generazione immagini.
 * La logica applicativa (coda, prompt, UI) non conosce i dettagli delle API.
 */
export interface ImageProvider {
  readonly id: ProviderId;
  readonly label: string;
  readonly model: string;
  readonly mock: boolean;
  readonly capabilities: ProviderCapabilities;
  readonly pricePerImage: number | null;
  generate(request: ImageRequest): Promise<ImageResult>;
  edit(request: ImageRequest): Promise<ImageResult>;
}

export interface AnalysisProvider {
  readonly model: string;
  readonly mock: boolean;
  /** Restituisce il testo grezzo (atteso JSON): la validazione avviene a livello applicativo. */
  analyze(image: ImageInput, prompt: string, signal: AbortSignal): Promise<string | {
    text: string;
    model?: string;
    usage?: Record<string, unknown>;
    costEstimate?: number;
    actualCost?: number;
  }>;
}
