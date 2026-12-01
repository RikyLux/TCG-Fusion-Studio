import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";
import type { FusionSide, GalleryFusion, ReviewStatus, Settings } from "./types";

export const queryKeys = {
  pokemon: ["pokemon"] as const,
  fusion: (h: number, b: number) => ["fusion", h, b] as const,
  settings: ["settings"] as const,
  summary: ["queue-summary"] as const,
  gallery: ["gallery"] as const,
  experiments: ["experiments"] as const,
  adapters: ["lora-adapters"] as const,
};

export function usePokemon() {
  return useQuery({ queryKey: queryKeys.pokemon, queryFn: api.pokemon, staleTime: Infinity });
}

export function useFusionPartners(side: FusionSide, fixedId: number | undefined, open: boolean) {
  return useQuery({
    queryKey: ["fusion-partners", side, fixedId],
    queryFn: () => api.fusionPartners(side, fixedId!),
    enabled: open && fixedId !== undefined,
    staleTime: 5 * 60_000,
  });
}

export function useFusion(headId: number | undefined, bodyId: number | undefined) {
  return useQuery({
    queryKey: queryKeys.fusion(headId ?? -1, bodyId ?? -1),
    queryFn: () => api.fusion(headId!, bodyId!),
    enabled: headId !== undefined && bodyId !== undefined,
    staleTime: 5 * 60_000,
    retry: false,
    placeholderData: keepPreviousData,
  });
}

export function useSpriteFusion(id: string) {
  return useQuery({
    queryKey: ["sprite-fusion", id], queryFn: () => api.spriteFusion(id), staleTime: 5 * 60_000, retry: false,
  });
}

export function useSettings() {
  return useQuery({ queryKey: queryKeys.settings, queryFn: api.settings, staleTime: 30_000 });
}

export function useAdapters(enabled = true) {
  return useQuery({ queryKey: queryKeys.adapters, queryFn: api.adapters, enabled });
}

export function useUpdateSettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<Settings>) => api.updateSettings(patch),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.settings }),
  });
}

/** Stato della coda: polling rapido mentre ci sono job attivi, lento altrimenti. */
export function useQueueSummary() {
  return useQuery({
    queryKey: queryKeys.summary,
    queryFn: api.queueSummary,
    refetchInterval: (query) => {
      const data = query.state.data;
      return data && data.queued + data.running > 0 ? 1500 : 6000;
    },
  });
}

const hasActiveJobs = (data: GalleryFusion[] | undefined) =>
  !!data?.some((f) => f.ideas.some((i) => i.jobs.some((j) => j.status === "queued" || j.status === "running")));

export function useGallery() {
  return useQuery({
    queryKey: queryKeys.gallery,
    queryFn: api.gallery,
    refetchInterval: (query) => (hasActiveJobs(query.state.data) ? 2000 : 10_000),
  });
}

/** Invalida galleria e coda dopo qualsiasi azione che cambia lo stato dei job. */
export function useInvalidateQueue() {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: queryKeys.gallery });
    void client.invalidateQueries({ queryKey: queryKeys.summary });
  };
}

export function useReview() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: ReviewStatus }) => api.review(id, status),
    // Aggiornamento ottimistico: la revisione appare subito.
    onMutate: async ({ id, status }) => {
      await client.cancelQueries({ queryKey: queryKeys.gallery });
      const previous = client.getQueryData<GalleryFusion[]>(queryKeys.gallery);
      client.setQueryData<GalleryFusion[]>(queryKeys.gallery, (data) =>
        data?.map((f) => ({
          ...f,
          ideas: f.ideas.map((idea) => ({
            ...idea,
            illustrations: idea.illustrations.map((ill) => (ill.id === id ? { ...ill, reviewStatus: status } : ill)),
          })),
        })),
      );
      return { previous };
    },
    onError: (_error, _vars, context) => context?.previous && client.setQueryData(queryKeys.gallery, context.previous),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.gallery }),
  });
}
