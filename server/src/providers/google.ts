import { estimateUsageUsd } from "../analytics/pricing.js";
import { config } from "../config.js";
import { ProviderError } from "../lib/errors.js";
import { toProviderError, wrapNetworkError } from "./http.js";
import type { AnalysisProvider, ImageInput, ImageProvider, ImageRequest, ImageResult } from "./types.js";

interface GeminiPart {
  text?: string;
  thought?: boolean;
  inlineData?: { mimeType: string; data: string };
}

interface GeminiResponse {
  candidates?: Array<{ content?: { parts?: GeminiPart[] }; finishReason?: string }>;
  promptFeedback?: { blockReason?: string };
  usageMetadata?: Record<string, unknown>;
  modelVersion?: string;
}

async function generateContent(
  apiKey: string,
  model: string,
  parts: Array<Record<string, unknown>>,
  generationConfig: Record<string, unknown>,
  signal: AbortSignal,
  onSubmit?: () => void,
): Promise<GeminiResponse> {
  if (!apiKey) throw new ProviderError("Configura GOOGLE_API_KEY per usare Gemini.", false);
  let response: Response;
  try {
    signal.throwIfAborted();
    onSubmit?.();
    response = await fetch(`${config.google.baseUrl}/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig }),
      signal,
      redirect: "error",
    });
  } catch (error) {
    wrapNetworkError("Google", error, signal);
  }
  if (!response.ok) throw await toProviderError("Google", response, apiKey);
  return (await response.json()) as GeminiResponse;
}

const imagePart = (image: ImageInput) => ({ inline_data: { mime_type: image.mimeType, data: image.data.toString("base64") } });

/**
 * Gemini image generation (generateContent con responseModalities IMAGE).
 * Il testo precede le immagini; l'ordine delle immagini corrisponde a "image 1", "image 2".
 */
export class GoogleImageProvider implements ImageProvider {
  readonly id = "google" as const;
  readonly label = "Google";
  readonly mock = false;
  readonly model = config.google.imageModel;
  readonly pricePerImage = config.google.pricePerImage;
  readonly capabilities = {
    referenceImage: true,
    multipleReferences: true,
    editing: true,
    nativeAspectRatios: ["1:1", "2:3", "3:4", "4:5", "9:16"],
  };

  constructor(private readonly apiKey: string) {}

  generate(request: ImageRequest) {
    return this.call(request);
  }

  edit(request: ImageRequest) {
    return this.call(request);
  }

  private async call(request: ImageRequest): Promise<ImageResult> {
    const body = await generateContent(
      this.apiKey,
      this.model,
      [{ text: request.prompt }, ...request.images.map(imagePart)],
      { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: config.google.aspectRatio, imageSize: config.google.imageSize } },
      request.signal,
      request.onSubmit,
    );
    if (body.promptFeedback?.blockReason) {
      throw new ProviderError(`Google: richiesta bloccata (${body.promptFeedback.blockReason}).`, false);
    }
    const candidate = body.candidates?.[0];
    const image = candidate?.content?.parts?.find((p) => !p.thought && p.inlineData?.data)?.inlineData;
    if (!image) {
      const text = candidate?.content?.parts?.find((p) => p.text)?.text;
      throw new ProviderError(
        `Google: nessuna immagine restituita (${candidate?.finishReason ?? "motivo sconosciuto"})${text ? ` — ${text.slice(0, 200)}` : ""}.`,
        false,
      );
    }
    return {
      data: Buffer.from(image.data, "base64"),
      mimeType: image.mimeType,
      model: this.model,
      costEstimate: this.estimate(body),
      raw: { usage: body.usageMetadata, modelVersion: body.modelVersion },
    };
  }

  private estimate(body: GeminiResponse) {
    if (config.google.baseUrl !== "https://generativelanguage.googleapis.com/v1beta") return;
    return estimateUsageUsd(this.id, body.modelVersion ?? this.model, body.usageMetadata, new Date().toISOString());
  }
}

export class GoogleAnalysisProvider implements AnalysisProvider {
  readonly mock = false;
  readonly model = config.google.analysisModel;

  constructor(private readonly apiKey: string) {}

  async analyze(image: ImageInput, prompt: string, signal: AbortSignal) {
    const body = await generateContent(
      this.apiKey,
      this.model,
      [{ text: prompt }, imagePart(image)],
      { responseMimeType: "application/json", temperature: 0.9 },
      signal,
    );
    const text = body.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? "").join("");
    if (!text) throw new ProviderError("Google: analisi senza contenuto.", false);
    const costEstimate = config.google.baseUrl === "https://generativelanguage.googleapis.com/v1beta"
      ? estimateUsageUsd("google", body.modelVersion ?? this.model, body.usageMetadata, new Date().toISOString()) : undefined;
    return { text, model: body.modelVersion, usage: body.usageMetadata, costEstimate: costEstimate ?? config.google.pricePerAnalysis ?? undefined };
  }
}
