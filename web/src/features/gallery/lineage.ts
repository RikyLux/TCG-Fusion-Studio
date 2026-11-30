import type { GalleryIdea, Illustration, Job, ProviderId, ReviewStatus, VariantKind } from "../../api/types";

/**
 * Una "linea" è una generazione originale con tutte le sue versioni successive
 * (Edit e Regenerate). Ogni linea è revisionabile in modo indipendente.
 */
export interface Lineage {
  id: string;
  variant: VariantKind;
  provider: ProviderId;
  rootJob: Job;
  versions: Illustration[];
  /** Edit/Regenerate in coda o in esecuzione su questa linea. */
  pending: Job[];
  /** Edit/Regenerate falliti, mostrati finché non vengono ripetuti. */
  failed: Job[];
}

const isActive = (job: Job) => job.status === "queued" || job.status === "running";

export function buildLineages(idea: GalleryIdea): Lineage[] {
  const illustrationByJob = new Map(idea.illustrations.map((i) => [i.jobId, i]));
  const illustrationById = new Map(idea.illustrations.map((i) => [i.id, i]));
  const lineages = new Map<string, Lineage>();
  const byLineageId = new Map<string, Lineage>();

  for (const job of idea.jobs.filter((j) => j.kind === "generate")) {
    const lineage: Lineage = { id: job.id, variant: job.variant, provider: job.provider, rootJob: job, versions: [], pending: [], failed: [] };
    lineages.set(job.id, lineage);
    const root = illustrationByJob.get(job.id);
    if (root) byLineageId.set(root.lineageId, lineage);
  }

  for (const illustration of idea.illustrations) {
    byLineageId.get(illustration.lineageId)?.versions.push(illustration);
  }

  for (const job of idea.jobs.filter((j) => j.kind !== "generate")) {
    const parent = job.parentIllustrationId ? illustrationById.get(job.parentIllustrationId) : undefined;
    const lineage = parent ? byLineageId.get(parent.lineageId) : undefined;
    if (!lineage) continue;
    if (isActive(job)) lineage.pending.push(job);
    else if (job.status === "failed") lineage.failed.push(job);
  }

  for (const lineage of lineages.values()) lineage.versions.sort((a, b) => a.version - b.version);
  return [...lineages.values()];
}

export function matchesReviewFilter(lineage: Lineage, filter: ReviewStatus | "all") {
  if (filter === "all") return true;
  if (lineage.versions.length === 0) return filter === "pending";
  return lineage.versions.some((v) => v.reviewStatus === filter);
}
