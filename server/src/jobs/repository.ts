import { getDb, json, now, type Database } from "../db/index.js";
import type { Idea, Illustration, Job, JobKind, JobStatus, ProviderId, QueueSummary, ReviewStatus, VariantKind } from "../domain.js";
import { notFound } from "../lib/errors.js";
import type { ResolvedFlux } from "../experiments/fluxConfig.js";

export interface JobRow {
  id: string;
  idea_id: string;
  kind: JobKind;
  variant: VariantKind;
  provider: ProviderId;
  model: string;
  prompt: string;
  prompt_version: string;
  refs: string;
  params: string;
  parent_illustration_id: string | null;
  status: JobStatus;
  cancel_requested: number;
  attempts: number;
  max_attempts: number;
  error: string | null;
  idempotency_key: string;
  cost_estimate: number | null;
  run_after: string;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface IdeaRow {
  id: string;
  head_id: number;
  body_id: number;
  sprite_id: string;
  title: string;
  mode: Idea["mode"];
  direction: string;
  variants: string;
  providers: string;
  quantity: number;
  concepts: string | null;
  created_at: string;
}

export interface IllustrationRow {
  id: string;
  job_id: string;
  idea_id: string;
  file: string;
  width: number | null;
  height: number | null;
  version: number;
  parent_id: string | null;
  lineage_id: string;
  review_status: ReviewStatus;
  metadata: string;
  created_at: string;
}

export type JobRef = { type: "sprite"; spriteId: string } | { type: "illustration"; illustrationId: string };

function publicFlux(row: JobRow): Job["flux"] {
  if (row.provider !== "flux") return;
  const { flux } = json.parse<{ flux?: ResolvedFlux }>(row.params, {});
  if (!flux) return;
  const { checkpoint, quality, adapters, weights } = flux;
  return { checkpoint, quality, adapters, weights: weights.map(({ name, version, kind, scale }) => ({ name, version, kind, scale })) };
}

function publicDirection(row: JobRow): Job["direction"] {
  if (row.variant !== "guided") return;
  const { direction, generation } = json.parse<{ direction?: Job["direction"]; generation?: { direction?: Job["direction"] } }>(row.params, {});
  return direction ?? generation?.direction;
}

export const toJob = (row: JobRow): Job => ({
  id: row.id,
  ideaId: row.idea_id,
  kind: row.kind,
  variant: row.variant,
  provider: row.provider,
  model: row.model,
  prompt: row.prompt,
  promptVersion: row.prompt_version,
  refs: json.parse<JobRef[]>(row.refs, []).map((r) => (r.type === "sprite" ? `sprite:${r.spriteId}` : `illustration:${r.illustrationId}`)),
  status: row.status,
  attempts: row.attempts,
  maxAttempts: row.max_attempts,
  error: row.error,
  costEstimate: row.cost_estimate,
  direction: publicDirection(row),
  flux: publicFlux(row),
  pixai: row.provider === "pixai" ? json.parse<{ pixai?: Job["pixai"] }>(row.params, {}).pixai : undefined,
  parentIllustrationId: row.parent_illustration_id,
  createdAt: row.created_at,
  startedAt: row.started_at,
  finishedAt: row.finished_at,
});

export const toIdea = (row: IdeaRow): Idea => ({
  id: row.id,
  title: row.title,
  mode: row.mode,
  direction: json.parse(row.direction, {}),
  variants: json.parse(row.variants, []),
  providers: json.parse(row.providers, []),
  quantity: row.quantity,
  createdAt: row.created_at,
});

export const toIllustration = (row: IllustrationRow): Illustration => ({
  id: row.id,
  jobId: row.job_id,
  ideaId: row.idea_id,
  url: `/api/illustrations/${row.id}/image`,
  width: row.width,
  height: row.height,
  version: row.version,
  parentId: row.parent_id,
  lineageId: row.lineage_id,
  reviewStatus: row.review_status,
  metadata: json.parse(row.metadata, {}),
  createdAt: row.created_at,
});

export class JobRepository {
  constructor(readonly db: Database = getDb()) {}

  job(id: string): JobRow {
    const row = this.db.get<JobRow>("SELECT * FROM jobs WHERE id = ?", id);
    if (!row) throw notFound(`Job ${id}`);
    return row;
  }

  idea(id: string): IdeaRow {
    const row = this.db.get<IdeaRow>("SELECT * FROM ideas WHERE id = ?", id);
    if (!row) throw notFound(`Idea ${id}`);
    return row;
  }

  illustration(id: string): IllustrationRow {
    const row = this.db.get<IllustrationRow>("SELECT * FROM illustrations WHERE id = ?", id);
    if (!row) throw notFound(`Illustrazione ${id}`);
    return row;
  }

  summary(): QueueSummary {
    const summary: QueueSummary = { queued: 0, running: 0, completed: 0, failed: 0, cancelled: 0 };
    for (const row of this.db.all<{ status: JobStatus; n: number }>("SELECT status, COUNT(*) n FROM jobs GROUP BY status")) {
      summary[row.status] = row.n;
    }
    return summary;
  }

  listJobs(filter: { status?: JobStatus; limit?: number } = {}): Job[] {
    const rows = filter.status
      ? this.db.all<JobRow>("SELECT * FROM jobs WHERE status = ? ORDER BY created_at DESC LIMIT ?", filter.status, filter.limit ?? 100)
      : this.db.all<JobRow>("SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?", filter.limit ?? 100);
    return rows.map(toJob);
  }

  /** Coda: prenota atomicamente il prossimo job eseguibile per i provider non saturi. */
  claimNext(availableProviders: ProviderId[]): JobRow | undefined {
    if (availableProviders.length === 0) return undefined;
    const placeholders = availableProviders.map(() => "?").join(",");
    const ts = now();
    return this.db.get<JobRow>(
      `UPDATE jobs SET status = 'running', attempts = attempts + 1, started_at = ?, updated_at = ?, error = NULL
       WHERE id = (
         SELECT id FROM jobs
         WHERE status = 'queued' AND cancel_requested = 0 AND run_after <= ? AND provider IN (${placeholders})
         ORDER BY run_after, created_at LIMIT 1
       ) AND status = 'queued'
       RETURNING *`,
      ts, ts, ts, ...availableProviders,
    );
  }

  setStatus(id: string, status: JobStatus, patch: { error?: string | null; runAfter?: string } = {}) {
    const ts = now();
    const finished = status === "completed" || status === "failed" || status === "cancelled" ? ts : null;
    this.db.run(
      `UPDATE jobs SET status = ?, error = ?, run_after = COALESCE(?, run_after), finished_at = ?, updated_at = ? WHERE id = ?`,
      status, patch.error ?? null, patch.runAfter ?? null, finished, ts, id,
    );
  }

  /** Dopo un crash o un riavvio, i job rimasti "running" tornano in coda. */
  recoverInterrupted() {
    const ts = now();
    const result = this.db.run(
      `UPDATE jobs SET status = CASE WHEN cancel_requested = 1 THEN 'cancelled' ELSE 'queued' END,
         run_after = ?, updated_at = ? WHERE status = 'running'`,
      ts, ts,
    );
    return Number(result.changes);
  }
}
