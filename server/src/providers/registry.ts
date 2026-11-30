import { config } from "../config.js";
import type { ProviderId, ProviderStatus } from "../domain.js";
import { GoogleAnalysisProvider, GoogleImageProvider } from "./google.js";
import { MockAnalysisProvider, MockImageProvider } from "./mock.js";
import { OpenAIImageProvider } from "./openai.js";
import type { AnalysisProvider, ImageProvider } from "./types.js";

/**
 * Punto unico in cui si decide quale implementazione usare per ogni provider.
 * Aggiungere un nuovo servizio (es. FalFluxProvider, PFI-010) significa
 * registrare qui un nuovo adapter, senza toccare coda, prompt o frontend.
 */
function createImageProviders(): Record<ProviderId, ImageProvider> {
  return {
    google: config.google.apiKey
      ? new GoogleImageProvider(config.google.apiKey)
      : new MockImageProvider("google", "Google", config.google.imageModel),
    openai: config.openai.apiKey
      ? new OpenAIImageProvider(config.openai.apiKey)
      : new MockImageProvider("openai", "OpenAI", config.openai.imageModel),
  };
}

let imageProviders: Record<ProviderId, ImageProvider> | undefined;
let analysisProvider: AnalysisProvider | undefined;

export function getImageProvider(id: ProviderId): ImageProvider {
  imageProviders ??= createImageProviders();
  return imageProviders[id];
}

export function getAnalysisProvider(): AnalysisProvider {
  analysisProvider ??= config.google.apiKey
    ? new GoogleAnalysisProvider(config.google.apiKey)
    : new MockAnalysisProvider();
  return analysisProvider;
}

/** Solo per i test. */
export function overrideProviders(overrides: { image?: Partial<Record<ProviderId, ImageProvider>>; analysis?: AnalysisProvider }) {
  imageProviders = { ...createImageProviders(), ...imageProviders, ...overrides.image };
  if (overrides.analysis) analysisProvider = overrides.analysis;
}

export const PROVIDER_IDS: readonly ProviderId[] = ["google", "openai"];

export function providerStatuses(): ProviderStatus[] {
  return PROVIDER_IDS.map((id) => {
    const p = getImageProvider(id);
    return {
      id,
      label: p.label,
      model: p.model,
      configured: !p.mock,
      mock: p.mock,
      pricePerImage: p.pricePerImage,
      capabilities: p.capabilities,
    };
  });
}
