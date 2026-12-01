import { estimateUsageUsd } from "../analytics/pricing.js";
import { config } from "../config.js";
import { ProviderError } from "../lib/errors.js";
import { toProviderError, wrapNetworkError } from "./http.js";
import type { ImageProvider, ImageRequest, ImageResult } from "./types.js";

interface OpenAIImageResponse {
  data?: Array<{ b64_json?: string }>;
  usage?: Record<string, unknown>;
}

/**
 * OpenAI Images API (endpoint /images/edits): accetta più immagini di riferimento
 * e restituisce base64. Il modello è configurabile via OPENAI_IMAGE_MODEL.
 */
export class OpenAIImageProvider implements ImageProvider {
  readonly id = "openai" as const;
  readonly label = "OpenAI";
  readonly mock = false;
  readonly model = config.openai.imageModel;
  readonly pricePerImage = config.openai.pricePerImage;
  readonly capabilities = {
    referenceImage: true,
    multipleReferences: true,
    editing: true,
    nativeAspectRatios: ["2:3"],
  };

  constructor(private readonly apiKey: string) {}

  generate(request: ImageRequest) {
    return this.call(request);
  }

  edit(request: ImageRequest) {
    return this.call(request);
  }

  private async call(request: ImageRequest): Promise<ImageResult> {
    if (!this.apiKey) throw new ProviderError("Configura OPENAI_API_KEY per generare immagini.", false);
    const form = new FormData();
    form.append("model", this.model);
    form.append("prompt", request.prompt);
    form.append("size", config.openai.imageSize);
    if (config.openai.imageQuality) form.append("quality", config.openai.imageQuality);
    form.append("n", "1");
    request.images.forEach((image, index) => {
      const ext = image.mimeType.split("/")[1] ?? "png";
      form.append("image[]", new Blob([new Uint8Array(image.data)], { type: image.mimeType }), `ref-${index + 1}.${ext}`);
    });

    let response: Response;
    try {
      request.signal.throwIfAborted();
      request.onSubmit?.();
      response = await fetch(`${config.openai.baseUrl}/images/edits`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.apiKey}` },
        body: form,
        signal: request.signal,
        redirect: "error",
      });
    } catch (error) {
      wrapNetworkError("OpenAI", error, request.signal);
    }
    if (!response.ok) throw await toProviderError("OpenAI", response, this.apiKey);

    const body = (await response.json()) as OpenAIImageResponse;
    const b64 = body.data?.[0]?.b64_json;
    if (!b64) throw new ProviderError("OpenAI: risposta senza immagine.", false);
    const costEstimate = config.openai.baseUrl === "https://api.openai.com/v1"
      ? estimateUsageUsd(this.id, this.model, body.usage, new Date().toISOString()) : undefined;
    return { data: Buffer.from(b64, "base64"), mimeType: "image/png", model: this.model, costEstimate, raw: { usage: body.usage } };
  }
}
