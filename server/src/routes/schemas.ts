import { z } from "zod";
import { MAX_QUANTITY } from "../jobs/planner.js";
import { fluxOptionsSchema } from "../experiments/fluxConfig.js";
import { pixaiOptionsSchema } from "../providers/pixai.js";
import { providerChoiceSchema as providerChoice, providerIdSchema as providerId } from "../settings.js";

const field = z.string().max(400).optional();

export const directionSchema = z
  .object({
    style: field,
    medium: field,
    background: field,
    scene: field,
    pose: field,
    camera: field,
    composition: field,
    lighting: field,
    mood: field,
    environmentPalette: field,
    additionalDetails: z.string().max(1000).optional(),
  })
  .strict();

const conceptSchema = z.object({
  title: z.string().max(80),
  summary: z.string().max(300),
  direction: directionSchema.partial(),
});

export const ideaInputSchema = z.object({
  title: z.string().max(80).optional(),
  mode: z.enum(["auto", "custom"]),
  direction: directionSchema.default({}),
  variants: z.array(z.enum(["creative", "guided"])).max(2).default([]),
  providers: providerChoice,
  quantity: z.number().int().min(1).max(MAX_QUANTITY),
  flux: fluxOptionsSchema.optional(),
  pixai: pixaiOptionsSchema.optional(),
  compareFluxBaseline: z.boolean().optional(),
  autonomousConcepts: z.array(conceptSchema).max(5).optional(),
  lockedFeatures: z.array(z.string().max(160)).max(10).optional(),
  acceptedConflicts: z.array(z.string().max(60)).max(10).optional(),
});

export const requestKey = z.string().min(8).max(100);

export const createIdeaSchema = z.object({
  spriteId: z.string().min(1).max(40),
  idea: ideaInputSchema,
  requestKey,
});

export const analysisSchema = z.object({
  spriteId: z.string().min(1).max(40),
  count: z.number().int(),
  refresh: z.boolean().optional(),
});

export const reviewSchema = z.object({ status: z.enum(["pending", "approved", "rejected"]) });

export const editSchema = z.object({
  instructions: z.string().min(1).max(1200),
  provider: providerId.optional(),
  pixai: pixaiOptionsSchema.optional(),
  requestKey,
});

export const regenerateSchema = z.object({
  direction: directionSchema.optional(),
  provider: providerId.optional(),
  acceptedConflicts: z.array(z.string().max(60)).max(10).optional(),
  flux: fluxOptionsSchema.optional(),
  pixai: pixaiOptionsSchema.optional(),
  requestKey,
});
