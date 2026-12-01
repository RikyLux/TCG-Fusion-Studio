import { z } from "zod";
import type { FluxOptions, FluxQuality, LoraKind } from "../domain.js";

export const DEFAULT_FLUX: FluxOptions = { checkpoint: "distilled", quality: "standard", adapters: [] };
export const FLUX_SIZES: Record<FluxQuality, { width: number; height: number; estimate: number }> = {
  draft: { width: 640, height: 896, estimate: 0.009 },
  standard: { width: 960, height: 1344, estimate: 0.011 },
  high: { width: 1280, height: 1792, estimate: 0.014 },
};
const KLEIN = "blackforestlabs/flux-3/klein";

export function fluxEndpoint(options: FluxOptions) {
  if (options.checkpoint === "base") return `${KLEIN}/base/edit-image/lora`;
  return `${KLEIN}/edit-image${options.adapters.length ? "/lora" : ""}`;
}

export function estimateFlux(options: FluxOptions) {
  const { width, height, estimate } = FLUX_SIZES[options.quality];
  if (options.checkpoint === "distilled" && options.adapters.length === 0) return estimate;
  const rate = options.checkpoint === "base" ? 0.035 : 0.012;
  return roundUsd(Math.ceil(width * height / 1_000_000) * rate);
}

export function trainingEndpoint(kind: LoraKind) {
  return `${KLEIN}/base/trainer${kind === "sprite-to-art" ? "/edit" : ""}`;
}

export function estimateTraining(kind: LoraKind, steps: number) {
  return roundUsd(steps * (kind === "sprite-to-art" ? 0.00422 : 0.0043));
}

const roundUsd = (amount: number) => Math.round(amount * 1_000_000) / 1_000_000;

export const checkpointSchema = z.enum(["distilled", "base"]);
export const loraKindSchema = z.enum(["sprite-to-art", "style"]);
export const fluxOptionsSchema = z.object({
  checkpoint: checkpointSchema,
  quality: z.enum(["draft", "standard", "high"]),
  adapters: z.array(z.object({ id: z.string().min(1).max(64), scale: z.number().min(0.1).max(2) })).max(2),
});

export interface ResolvedFlux extends FluxOptions {
  weights: { id: string; name: string; version: string; kind: LoraKind; trigger: string; url: string; scale: number }[];
}
