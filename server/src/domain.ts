/**
 * Tipi di dominio condivisi tra backend e frontend.
 * Questo file deve contenere SOLO tipi: viene importato anche dal bundle React.
 */

export type ProviderId = "google" | "openai" | "flux" | "pixai";
export type ProviderChoice = ProviderId | "both" | ProviderId[];
export interface PixAIOptions {
  loras: { versionId: string; weight: number }[];
}
export type FluxCheckpoint = "distilled" | "base";
export type FluxQuality = "draft" | "standard" | "high";
export type LoraKind = "sprite-to-art" | "style";
export type DatasetSplit = "train" | "validation" | "test";

export interface FluxOptions {
  checkpoint: FluxCheckpoint;
  quality: FluxQuality;
  adapters: { id: string; scale: number }[];
}

export interface LoraValidation {
  fidelity: number;
  style: number;
  variety: number;
  reviewSeconds: number;
  approvedCostUsd: number;
  notes: string;
}

export interface LoraAdapter {
  id: string;
  name: string;
  version: string;
  kind: LoraKind;
  checkpoint: FluxCheckpoint;
  trigger: string;
  datasetId: string | null;
  trainingCostUsd: number | null;
  validation: LoraValidation | null;
  status: "unvalidated" | "ready";
}

export interface TrainingSample {
  illustrationId: string;
  fusionName: string;
  spriteId: string;
  spriteUrl: string;
  illustrationUrl: string;
  provider: ProviderId;
  model: string;
  credit: string;
  instruction: string;
  eligible: boolean;
}

export interface TrainingDataset {
  id: string;
  name: string;
  createdAt: string;
  counts: Record<DatasetSplit, number>;
  omittedDuplicates: number;
}

export interface BenchmarkSample {
  illustrationId: string;
  fusionName: string;
  split: Exclude<DatasetSplit, "train">;
}

export interface TrainingRun {
  id: string;
  datasetId: string;
  kind: LoraKind;
  name: string;
  version: string;
  trigger: string;
  steps: number;
  estimateUsd: number;
  status: "quoted" | "submitting" | "queued" | "running" | "completed" | "failed" | "uncertain";
  error: string | null;
  adapterId: string | null;
}

export interface ExperimentsState {
  samples: TrainingSample[];
  datasets: TrainingDataset[];
  adapters: LoraAdapter[];
  runs: TrainingRun[];
}

export interface Pokemon {
  generation?: number;
  id: number;
  name: string;
  spriteUrl: string | null;
  types?: string[];
  customFusions?: { head: number; body: number };
}

export type FusionSide = "head" | "body";
export type FusionAvailability = "custom" | "automatic" | "missing";

export interface FusionPartners {
  complete: boolean;
  partners: Partial<Record<number, FusionAvailability>>;
}

export interface FusionSprite {
  id: string;
  headId: number;
  bodyId: number;
  /** "" per lo sprite principale, lettere per le varianti alternative. */
  variant: string;
  url: string;
  /** null = crediti non disponibili nella sorgente (mai inventati). */
  artists: string[] | null;
  source: string;
}

export interface Fusion {
  /** Coppia ordinata "head.body": A+B è diverso da B+A. */
  id: string;
  head: Pokemon;
  body: Pokemon;
  name: string;
  sprites: FusionSprite[];
}

export interface CatalogInfo {
  source: string;
  sourceLabel: string;
  isDemo: boolean;
  pokemonCount: number;
  fusionSpriteCount: number;
}

/** Indicazioni artistiche — tutte facoltative. I campi vuoti vengono omessi dal prompt. */
export interface ArtDirection {
  style?: string;
  medium?: string;
  background?: string;
  scene?: string;
  pose?: string;
  camera?: string;
  composition?: string;
  lighting?: string;
  mood?: string;
  environmentPalette?: string;
  additionalDetails?: string;
}

export type IdeaMode = "auto" | "custom";
export type VariantKind = "creative" | "guided";
export type JobKind = "generate" | "edit" | "regenerate";
export type JobStatus = "queued" | "running" | "completed" | "failed" | "cancelled";
export type ReviewStatus = "pending" | "approved" | "rejected";

export interface ArtConcept {
  title: string;
  summary: string;
  direction: ArtDirection;
}

export interface SpriteAnalysis {
  /** Tratti "reference-locked" da preservare in ogni generazione. */
  creature: {
    description: string;
    lockedFeatures: string[];
    palette: string[];
    ambiguities: string[];
  };
  concepts: ArtConcept[];
}

export interface SpriteAnalysisResult {
  analysis: SpriteAnalysis;
  model: string;
  promptVersion: string;
  cached: boolean;
  /** true quando l'analisi è prodotta dal provider mock (nessuna API key). */
  mock: boolean;
  costEstimate?: number;
  actualCost?: number;
}

export interface IdeaInput {
  title?: string;
  mode: IdeaMode;
  direction: ArtDirection;
  variants: VariantKind[];
  providers: ProviderChoice;
  quantity: number;
  flux?: FluxOptions;
  pixai?: PixAIOptions;
  compareFluxBaseline?: boolean;
  /** Concept autonomi (da analisi) da usare in modalità auto, uno per immagine. */
  autonomousConcepts?: ArtConcept[];
  lockedFeatures?: string[];
  /** Conflitti di cui l'utente ha accettato consapevolmente l'override. */
  acceptedConflicts?: string[];
}

export interface PromptConflict {
  id: string;
  field: keyof ArtDirection;
  message: string;
  /** true = vincolo modificabile con override intenzionale; false = sempre bloccante. */
  overridable: boolean;
}

export interface PromptPreview {
  variant: VariantKind;
  provider: ProviderId;
  prompt: string;
  promptVersion: string;
  costEstimate?: number | null;
}

export interface PlannedJob {
  variant: VariantKind;
  provider: ProviderId;
  index: number;
}

export interface Job {
  id: string;
  ideaId: string;
  kind: JobKind;
  variant: VariantKind;
  provider: ProviderId;
  model: string;
  prompt: string;
  promptVersion: string;
  refs: string[];
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  error: string | null;
  costEstimate: number | null;
  direction?: ArtDirection;
  flux?: FluxOptions & { weights: { name: string; version: string; kind: LoraKind; scale: number }[] };
  pixai?: PixAIOptions;
  parentIllustrationId: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface Illustration {
  id: string;
  jobId: string;
  ideaId: string;
  url: string;
  width: number | null;
  height: number | null;
  version: number;
  parentId: string | null;
  lineageId: string;
  reviewStatus: ReviewStatus;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface Idea {
  id: string;
  title: string;
  mode: IdeaMode;
  direction: ArtDirection;
  variants: VariantKind[];
  providers: ProviderId[];
  quantity: number;
  createdAt: string;
}

export interface GalleryIdea extends Idea {
  jobs: Job[];
  illustrations: Illustration[];
}

export interface GalleryFusion {
  fusion: Fusion;
  sprite: FusionSprite;
  ideas: GalleryIdea[];
}

export interface StudioAnalytics {
  illustrations: number;
  originals: number;
  sprites: number;
  catalogSprites: number;
  pokemonSprites: number;
  billing: ProviderBilling[];
  reviews: Record<ReviewStatus, number>;
  exports: number;
  exportedCards: number;
  recentSprites: { spriteId: string; name: string; illustrations: number; approved: number; latest: string }[];
  usage: {
    provider: ProviderId;
    operation: JobKind | "analysis" | "training";
    calls: number;
    actualUsd: number | null;
    estimatedUsd: number | null;
    credits: number | null;
    unknown: number;
  }[];
}

export interface ProviderBilling {
  provider: "google" | "openai";
  configured: boolean;
  report: { totalUsd: number | null; from: string; syncedAt: string } | null;
}

export interface QueueSummary {
  queued: number;
  running: number;
  completed: number;
  failed: number;
  cancelled: number;
}

export interface Settings {
  defaultProvider: ProviderChoice;
  defaultQuantity: number;
  concurrency: number;
  perProviderConcurrency: number;
  exportWidth: number;
  exportBackground: "blur" | "solid";
  fluxEnabled: boolean;
  fluxBudgetUsd: number;
  trainingBudgetUsd: number;
  fluxDefaults: FluxOptions;
}

export interface ProviderStatus {
  id: ProviderId;
  label: string;
  model: string;
  configured: boolean;
  mock: boolean;
  enabled?: boolean;
  pricePerImage: number | null;
  capabilities: ProviderCapabilities;
}

export interface ProviderCapabilities {
  referenceImage: boolean;
  multipleReferences: boolean;
  editing: boolean;
  nativeAspectRatios: string[];
  lora?: boolean;
  qualities?: FluxQuality[];
  dimensions?: { width: number; height: number }[];
}

export interface SettingsResponse {
  settings: Settings;
  providers: ProviderStatus[];
  catalog: CatalogInfo;
}

export interface ExportPreview {
  width: number;
  height: number;
  /** Percentuale dell'area finale riempita con estensione di sfondo (nessun taglio, nessuna deformazione). */
  paddingRatio: number;
  needsReview: boolean;
  previewUrl: string;
}
