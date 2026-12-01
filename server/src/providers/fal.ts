import { createFalClient, type FalClient } from "@fal-ai/client";
import { config } from "../config.js";
import { DEFAULT_FLUX, FLUX_SIZES, estimateFlux, fluxEndpoint } from "../experiments/fluxConfig.js";
import { ProviderError } from "../lib/errors.js";
import type { ImageProvider, ImageRequest, ImageResult } from "./types.js";

let client: FalClient | undefined;

export function getFalClient() {
  if (!config.fal.apiKey) throw new ProviderError("Configura FAL_KEY per usare FLUX.", false);
  client ??= createFalClient({ credentials: config.fal.apiKey, retry: { maxRetries: 0 } });
  return client;
}

export function isFalMedia(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.port && !url.username && !url.password &&
      (url.hostname === "fal.media" || url.hostname.endsWith(".fal.media"));
  } catch {
    return false;
  }
}

export class FalFluxProvider implements ImageProvider {
  readonly id = "flux" as const;
  readonly label = "FLUX Klein";
  readonly mock = false;
  readonly model = fluxEndpoint(DEFAULT_FLUX);
  readonly pricePerImage = estimateFlux(DEFAULT_FLUX);
  readonly capabilities = {
    referenceImage: true, multipleReferences: true, editing: true, nativeAspectRatios: ["5:7"],
    lora: true, qualities: ["draft", "standard", "high"] as ("draft" | "standard" | "high")[],
    dimensions: Object.values(FLUX_SIZES).map(({ width, height }) => ({ width, height })),
  };

  constructor(private readonly client: () => FalClient = getFalClient) {}

  generate(request: ImageRequest) {
    return this.run(request);
  }

  edit(request: ImageRequest) {
    return this.run(request);
  }

  private async run(request: ImageRequest): Promise<ImageResult> {
    const options = request.flux;
    if (!options) throw new ProviderError("Configurazione FLUX assente nel job.", false);
    const model = fluxEndpoint(options);
    const fal = this.client();
    const { width, height } = FLUX_SIZES[options.quality];
    let requestId = request.remoteId;
    try {
      request.signal.throwIfAborted();
      if (!requestId) {
        request.onSubmit?.();
        const submission = await fal.queue.submit(model, {
          input: {
            prompt: request.prompt,
            image_urls: request.images.map(({ mimeType, data }) => `data:${mimeType};base64,${data.toString("base64")}`),
            image_size: { width, height },
            output_format: "png",
            enable_prompt_expansion: false,
            num_images: 1,
            ...(options.weights.length ? { loras: options.weights.map(({ url, scale }) => ({ path: url, scale })) } : {}),
          },
          startTimeout: 75,
        });
        requestId = submission.request_id;
        request.saveRemoteId?.(requestId);
      }

      await fal.queue.subscribeToStatus(model, { requestId, abortSignal: request.signal, pollInterval: 1500 });
      request.signal.throwIfAborted();
      const { data } = await fal.queue.result(model, { requestId });
      const result = data as { images?: { url: string; content_type?: string }[] };
      const image = result.images?.[0];
      if (!image?.url || !isFalMedia(image.url)) throw new ProviderError("FLUX ha restituito un riferimento immagine non valido.", false);
      request.onUsage?.({}, true);
      const response = await fetch(image.url, { redirect: "error", signal: request.signal });
      if (!response.ok) throw new ProviderError(`Download immagine FLUX non disponibile (HTTP ${response.status}).`, response.status >= 500);
      return {
        data: Buffer.from(await response.arrayBuffer()),
        mimeType: image.content_type ?? "image/png",
        model,
        raw: { requestId },
      };
    } catch (error) {
      if (requestId && request.signal.aborted && String(request.signal.reason).includes("annullato")) {
        void fal.queue.cancel(model, { requestId }).catch(() => undefined);
      }
      if (error instanceof ProviderError) throw error;
      const status = (error as { status?: number }).status;
      const retryable = !!requestId && (status === undefined || status === 429 || status >= 500);
      const detail = requestId ? "Richiesta o risultato temporaneamente indisponibile." : "Invio non confermato da fal.ai.";
      throw new ProviderError(`FLUX: ${detail}${status ? ` (HTTP ${status})` : ""}`, retryable);
    }
  }
}
