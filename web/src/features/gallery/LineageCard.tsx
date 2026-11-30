import clsx from "clsx";
import { Ban, Check, Download, Expand, PencilLine, RefreshCw, RotateCcw, TriangleAlert, X } from "lucide-react";
import { useState } from "react";
import { api } from "../../api/client";
import { useInvalidateQueue, useReview } from "../../api/hooks";
import type { Illustration, Job } from "../../api/types";
import { Badge, type Tone } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Spinner } from "../../components/ui/Spinner";
import { useToast } from "../../components/ui/Toast";
import { formatCost, jobStatusLabel, providerLabel, reviewLabel } from "../../lib/format";
import type { Lineage } from "./lineage";

export type LineageAction = "open" | "edit" | "regenerate" | "export";

interface LineageCardProps {
  lineage: Lineage;
  onAction: (action: LineageAction, illustration: Illustration) => void;
}

const reviewTone: Record<Illustration["reviewStatus"], Tone> = { pending: "neutral", approved: "success", rejected: "danger" };

function JobState({ job }: { job: Job }) {
  const invalidate = useInvalidateQueue();
  const toast = useToast();
  const run = (fn: () => Promise<unknown>) =>
    fn()
      .then(invalidate)
      .catch((e: Error) => toast.show({ tone: "error", title: "Operazione non riuscita", description: e.message }));

  if (job.status === "failed" || job.status === "cancelled") {
    return (
      <div className={clsx("job-state", `job-state--${job.status}`)}>
        {job.status === "failed" ? <TriangleAlert size={22} /> : <Ban size={22} />}
        <strong>{jobStatusLabel[job.status]}</strong>
        {job.error && <p title={job.error}>{job.error}</p>}
        <Button size="sm" icon={<RotateCcw size={14} />} onClick={() => run(() => api.retryJob(job.id))}>
          Riprova
        </Button>
      </div>
    );
  }
  return (
    <div className="job-state">
      <Spinner size={24} />
      <strong>{jobStatusLabel[job.status]}</strong>
      {job.attempts > 1 && <small className="muted">tentativo {job.attempts}/{job.maxAttempts}</small>}
      {job.error && <small className="muted" title={job.error}>{job.error}</small>}
      <Button size="sm" variant="ghost" icon={<X size={14} />} onClick={() => run(() => api.cancelJob(job.id))}>
        Annulla
      </Button>
    </div>
  );
}

export function LineageCard({ lineage, onAction }: LineageCardProps) {
  const review = useReview();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const latest = lineage.versions.at(-1);
  const current = lineage.versions.find((v) => v.id === selectedId) ?? latest;
  const mock = current?.metadata.mock === true;

  return (
    <article className={clsx("result-card", current && `is-${current.reviewStatus}`)}>
      <div className="result-card__media">
        {current ? (
          <button type="button" className="result-card__image" onClick={() => onAction("open", current)} aria-label="Apri a risoluzione piena">
            <img src={current.url} alt={`Illustrazione ${providerLabel[lineage.provider]} v${current.version}`} loading="lazy" />
          </button>
        ) : (
          <JobState job={lineage.rootJob} />
        )}

        {lineage.pending.length > 0 && (
          <div className="result-card__overlay">
            <Spinner size={18} />
            <span>{lineage.pending[0]!.kind === "edit" ? "Modifica in corso…" : "Rigenerazione in corso…"}</span>
          </div>
        )}

        <div className="result-card__badges">
          {current && <Badge tone={reviewTone[current.reviewStatus]}>{reviewLabel[current.reviewStatus]}</Badge>}
          {mock && <Badge tone="warning">mock</Badge>}
        </div>
      </div>

      {lineage.failed.length > 0 && (
        <p className="result-card__error" title={lineage.failed.at(-1)!.error ?? undefined}>
          <TriangleAlert size={14} /> {lineage.failed.at(-1)!.kind === "edit" ? "Modifica" : "Rigenerazione"} fallita: {lineage.failed.at(-1)!.error}
        </p>
      )}

      <div className="result-card__footer">
        <div className="result-card__info">
          <span className="mono small">{lineage.rootJob.model}</span>
          <span className="muted small">costo {formatCost(lineage.rootJob.costEstimate)}</span>
        </div>

        {lineage.versions.length > 1 && (
          <div className="versions" role="tablist" aria-label="Versioni">
            {lineage.versions.map((v) => (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={v.id === current?.id}
                className={clsx("versions__item", v.id === current?.id && "is-active", `is-${v.reviewStatus}`)}
                onClick={() => setSelectedId(v.id)}
                title={`Versione ${v.version} · ${v.metadata.kind === "edit" ? "modifica" : v.metadata.kind === "regenerate" ? "rigenerazione" : "originale"}`}
              >
                v{v.version}
              </button>
            ))}
          </div>
        )}

        {current && (
          <div className="result-card__actions">
            <Button
              size="sm"
              variant={current.reviewStatus === "approved" ? "success" : "ghost"}
              iconOnly
              icon={<Check size={15} />}
              onClick={() => review.mutate({ id: current.id, status: current.reviewStatus === "approved" ? "pending" : "approved" })}
              aria-pressed={current.reviewStatus === "approved"}
            >
              Approva
            </Button>
            <Button
              size="sm"
              variant={current.reviewStatus === "rejected" ? "danger" : "ghost"}
              iconOnly
              icon={<X size={15} />}
              onClick={() => review.mutate({ id: current.id, status: current.reviewStatus === "rejected" ? "pending" : "rejected" })}
              aria-pressed={current.reviewStatus === "rejected"}
            >
              Scarta
            </Button>
            <span className="result-card__spacer" />
            <Button size="sm" variant="ghost" iconOnly icon={<PencilLine size={15} />} onClick={() => onAction("edit", current)}>
              Richiedi modifiche
            </Button>
            <Button size="sm" variant="ghost" iconOnly icon={<RefreshCw size={15} />} onClick={() => onAction("regenerate", current)}>
              Rigenera da zero
            </Button>
            <Button size="sm" variant="ghost" iconOnly icon={<Expand size={15} />} onClick={() => onAction("open", current)}>
              Confronta
            </Button>
            <Button
              size="sm"
              variant={current.reviewStatus === "approved" ? "primary" : "ghost"}
              iconOnly
              icon={<Download size={15} />}
              onClick={() => onAction("export", current)}
            >
              Esporta
            </Button>
          </div>
        )}
      </div>
    </article>
  );
}
