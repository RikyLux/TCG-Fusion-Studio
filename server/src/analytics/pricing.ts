import type { ProviderId } from "../domain.js";

type Usage = Record<string, unknown>;

const tokens = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
const object = (value: unknown): Usage => value && typeof value === "object" ? value as Usage : {};

// Standard Images API rates in USD per million tokens.
// https://developers.openai.com/api/docs/pricing
function openAiCost(model: string, usage: Usage) {
  if (!/^gpt-image-2\.[56]-(?:sunburst|flare)(?:-\d{4}-\d{2}-\d{2})?$/.test(model)) return;
  const details = object(usage.input_tokens_details);
  const inputImage = tokens(details.image_tokens);
  const inputText = tokens(details.text_tokens);
  const output = tokens(usage.output_tokens);
  if (inputImage === undefined || inputText === undefined || output === undefined) return;
  return (inputImage * 8 + inputText * 5 + output * 30) / 1_000_000;
}

// Standard Gemini Developer API rates in USD per million tokens.
// https://ai.google.dev/gemini-api/docs/pricing
function googleCost(model: string, usage: Usage, createdAt: string) {
  if (usage.serviceTier !== undefined && String(usage.serviceTier).toLowerCase() !== "standard") return;
  const input = tokens(usage.promptTokenCount);
  const output = tokens(usage.candidatesTokenCount);
  const thinking = tokens(usage.thoughtsTokenCount) ?? 0;
  const cached = tokens(usage.cachedContentTokenCount) ?? 0;
  if (input === undefined || output === undefined || cached > input) return;

  if (model === "gemini-3.8-flash") {
    const inputRate = createdAt.slice(0, 10) < "2027-01-01" ? 0.75 : 1.5;
    return ((input - cached) * inputRate + cached * inputRate / 10 + (output + thinking) * inputRate * 5) / 1_000_000;
  }
  const rates = model === "gemini-nano-banana-2.1" ? { input: 1.5, text: 7.5, image: 30 }
    : model === "gemini-3.1-flash-image" ? { input: 0.5, text: 3, image: 60 } : undefined;
  if (!rates || cached || !Array.isArray(usage.candidatesTokensDetails)) return;
  const image = usage.candidatesTokensDetails.reduce((total, entry: unknown) => {
    const detail = object(entry);
    return detail.modality === "IMAGE" ? total + (tokens(detail.tokenCount) ?? 0) : total;
  }, 0);
  if (image > output) return;
  return (input * rates.input + (output - image + thinking) * rates.text + image * rates.image) / 1_000_000;
}

export function estimateUsageUsd(provider: ProviderId, model: string | null, usage: unknown, createdAt: string) {
  if (!model || !usage) return;
  const counts = object(usage);
  if (provider === "openai") return openAiCost(model, counts);
  if (provider === "google") return googleCost(model, counts, createdAt);
}
