import type {
  ArtDirection,
  CatalogInfo,
  ExportPreview,
  Fusion,
  FusionPartners,
  FusionSide,
  GalleryFusion,
  Idea,
  IdeaInput,
  Illustration,
  Job,
  JobStatus,
  Pokemon,
  PromptConflict,
  PromptPreview,
  ProviderId,
  QueueSummary,
  ReviewStatus,
  Settings,
  SettingsResponse,
  SpriteAnalysisResult,
} from "./types";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const response = await fetch(`/api${path}`, {
    ...rest,
    headers: json !== undefined ? { "Content-Type": "application/json", ...rest.headers } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: { code: string; message: string; details?: unknown } } | null;
    throw new ApiError(
      response.status,
      body?.error?.code ?? "http_error",
      body?.error?.message ?? `Errore HTTP ${response.status}`,
      body?.error?.details,
    );
  }
  return response.json() as Promise<T>;
}

export const api = {
  catalogInfo: () => request<CatalogInfo>("/catalog/info"),
  pokemon: () => request<Pokemon[]>("/catalog/pokemon"),
  fusion: (headId: number, bodyId: number) => request<Fusion>(`/fusions/${headId}/${bodyId}`),
  fusionPartners: (side: FusionSide, fixedId: number) => request<FusionPartners>(`/catalog/pokemon/${fixedId}/partners?side=${side}`),
  randomFusion: (params: { headId?: number; bodyId?: number; customOnly?: boolean; exclude?: { headId: number; bodyId: number } }) => {
    const search = new URLSearchParams();
    if (params.headId !== undefined) search.set("headId", String(params.headId));
    if (params.bodyId !== undefined) search.set("bodyId", String(params.bodyId));
    if (params.customOnly) search.set("customOnly", "true");
    if (params.exclude) {
      search.set("excludeHead", String(params.exclude.headId));
      search.set("excludeBody", String(params.exclude.bodyId));
    }
    return request<{ headId: number; bodyId: number }>(`/fusions/random?${search}`);
  },

  analyze: (spriteId: string, count: number, refresh = false) =>
    request<SpriteAnalysisResult>("/analysis", { method: "POST", json: { spriteId, count, refresh } }),
  previewPrompts: (idea: IdeaInput) =>
    request<{ prompts: PromptPreview[]; conflicts: PromptConflict[]; jobCount: number }>("/prompts/preview", { method: "POST", json: idea }),
  createIdea: (spriteId: string, idea: IdeaInput, requestKey: string) =>
    request<{ idea: Idea; jobs: Job[]; duplicate: boolean }>("/ideas", { method: "POST", json: { spriteId, idea, requestKey } }),

  queueSummary: () => request<QueueSummary>("/jobs/summary"),
  jobs: (status?: JobStatus) => request<Job[]>(`/jobs${status ? `?status=${status}` : ""}`),
  cancelJob: (id: string) => request<Job>(`/jobs/${id}/cancel`, { method: "POST" }),
  retryJob: (id: string) => request<Job>(`/jobs/${id}/retry`, { method: "POST" }),

  gallery: () => request<GalleryFusion[]>("/gallery"),
  review: (id: string, status: ReviewStatus) => request<Illustration>(`/illustrations/${id}/review`, { method: "POST", json: { status } }),
  edit: (id: string, instructions: string, requestKey: string, provider?: ProviderId) =>
    request<Job>(`/illustrations/${id}/edit`, { method: "POST", json: { instructions, requestKey, provider } }),
  regenerate: (id: string, requestKey: string, options: { direction?: ArtDirection; provider?: ProviderId } = {}) =>
    request<Job>(`/illustrations/${id}/regenerate`, { method: "POST", json: { ...options, requestKey } }),
  exportInfo: (id: string) => request<ExportPreview>(`/illustrations/${id}/export/info`),
  exportUrl: (id: string) => `/api/illustrations/${id}/export`,

  settings: () => request<SettingsResponse>("/settings"),
  updateSettings: (patch: Partial<Settings>) => request<Settings>("/settings", { method: "PUT", json: patch }),
};
