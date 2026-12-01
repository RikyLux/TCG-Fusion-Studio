import { config } from "../config.js";
import type { ProviderId, ProviderStatus } from "../domain.js";
import { FalFluxProvider } from "./fal.js";
import { GoogleAnalysisProvider, GoogleImageProvider } from "./google.js";
import { MockAnalysisProvider, MockImageProvider } from "./mock.js";
import { OpenAIImageProvider } from "./openai.js";
import { PixAIProvider } from "./pixai.js";
import type { AnalysisProvider, ImageProvider } from "./types.js";

/**
 * Punto unico in cui si decide quale implementazione usare per ogni provider.
 * Aggiungere un nuovo servizio (es. FalFluxProvider, PFI-010) significa
 * registrare qui un nuovo adapter, senza toccare coda, prompt o frontend.
 */
function createImageProviders(): Record<ProviderId, ImageProvider> {
  return {
    google: config.mock.enabled
      ? new MockImageProvider("google", "Google", config.google.imageModel)
      : new GoogleImageProvider(config.google.apiKey ?? ""),
    openai: config.mock.enabled
      ? new MockImageProvider("openai", "OpenAI", config.openai.imageModel)
      : new OpenAIImageProvider(config.openai.apiKey ?? ""),
    flux: new FalFluxProvider(),
    pixai: new PixAIProvider(config.pixai.apiKey ?? ""),
  };
}

let imageProviders: Record<ProviderId, ImageProvider> | undefined;
let analysisProvider: AnalysisProvider | undefined;

export function getImageProvider(id: ProviderId): ImageProvider {
  imageProviders ??= createImageProviders();
  return imageProviders[id];
}

export function getAnalysisProvider(): AnalysisProvider {
  analysisProvider ??= config.mock.enabled ? new MockAnalysisProvider() : new GoogleAnalysisProvider(config.google.apiKey ?? "");
  return analysisProvider;
}

/** Solo per i test. */
export function overrideProviders(overrides: { image?: Partial<Record<ProviderId, ImageProvider>>; analysis?: AnalysisProvider }) {
  imageProviders = { ...createImageProviders(), ...imageProviders, ...overrides.image };
  if (overrides.analysis) analysisProvider = overrides.analysis;
}

export const PROVIDER_IDS: readonly ProviderId[] = ["google", "openai", "flux", "pixai"];

export function providerConfigured(id: ProviderId) {
  return Boolean(id === "flux" ? config.fal.apiKey : config[id].apiKey);
}

export function providerStatuses(fluxEnabled = false): ProviderStatus[] {
  return PROVIDER_IDS.map((id) => {
    const p = getImageProvider(id);
    return {
      id,
      label: p.label,
      model: p.model,
      configured: providerConfigured(id),
      mock: p.mock,
      enabled: providerConfigured(id) && (id !== "flux" || fluxEnabled),
      pricePerImage: p.pricePerImage,
      capabilities: p.capabilities,
    };
  });
}
