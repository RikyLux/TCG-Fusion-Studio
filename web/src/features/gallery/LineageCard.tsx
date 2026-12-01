import clsx from "clsx";
import { Ban, Check, Download, Expand, FlaskConical, PencilLine, RefreshCw, RotateCcw, TriangleAlert, X } from "lucide-react";
import { useState } from "react";
import { api } from "../../api/client";
import { useInvalidateQueue, useReview } from "../../api/hooks";
import type { Illustration, Job } from "../../api/types";
import { Badge, type Tone } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Spinner } from "../../components/ui/Spinner";
import { useToast } from "../../components/ui/Toast";
import { formatCost, formatPixAICredits, jobStatusLabel, providerLabel, reviewLabel, variantLabel } from "../../lib/format";
import type { Lineage } from "./lineage";

export type LineageAction = "open" | "edit" | "regenerate" | "export" | "training";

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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const latest = lineage.versions.at(-1);
  const current = lineage.versions.find((v) => v.id === selectedId) ?? latest;
  const cost = typeof current?.metadata.actualCost === "number" ? current.metadata.actualCost : null;
  const estimate = typeof current?.metadata.costEstimate === "number" ? current.metadata.costEstimate
    : !current || current.jobId === lineage.rootJob.id ? lineage.rootJob.costEstimate : null;
  const flux = current ? current.metadata.flux as Job["flux"] : lineage.rootJob.flux;
  const producer = current?.metadata.provider as Job["provider"] | undefined;
  const credits = typeof current?.metadata.creditsUsed === "number" ? current.metadata.creditsUsed : null;

  return (
    <article className={clsx("result-card", current && `is-${current.reviewStatus}`)}>
      <div className="result-card__media">
        {current ? (
          <button type="button" className="result-card__image" onClick={() => onAction("open", current)} aria-label="Apri a risoluzione piena">
            <img src={current.url} alt={`Illustrazione ${providerLabel[producer ?? lineage.provider]} v${current.version}`} loading="lazy" />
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
        </div>
      </div>

      {lineage.failed.length > 0 && (
        <p className="result-card__error" title={lineage.failed.at(-1)!.error ?? undefined}>
          <TriangleAlert size={14} /> {lineage.failed.at(-1)!.kind === "edit" ? "Modifica" : "Rigenerazione"} fallita: {lineage.failed.at(-1)!.error}
        </p>
      )}

      <div className="result-card__footer">
        <div className="result-card__info">
          <strong className="small">{providerLabel[producer ?? lineage.provider]} · {variantLabel[lineage.variant]}</strong>
          <span className="mono small">{String(current?.metadata.model ?? lineage.rootJob.model)}</span>
          <span className="muted small">{credits !== null ? formatPixAICredits(credits)
            : (producer ?? lineage.provider) === "pixai" ? "Crediti PixAI n/d"
            : `${cost === null ? "Stima" : "Costo effettivo"} ${formatCost(cost ?? estimate)}`}</span>
          {flux && <span className="small">{flux.checkpoint === "base" ? "Base" : "Distilled"} · {flux.weights.length
            ? flux.weights.map((adapter) => `${adapter.name} ${adapter.version} · ×${adapter.scale}`).join(" + ") : "Senza LoRA"}</span>}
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

        {current && <IllustrationActions illustration={current} onAction={(action) => onAction(action, current)} />}
      </div>
    </article>
  );
}

export function IllustrationActions({ illustration: current, onAction }: {
  illustration: Illustration;
  onAction: (action: LineageAction) => void;
}) {
  const review = useReview();
  return (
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
      <Button size="sm" variant="ghost" iconOnly icon={<PencilLine size={15} />} onClick={() => onAction("edit")}>
        Richiedi modifiche
      </Button>
      <Button size="sm" variant="ghost" iconOnly icon={<RefreshCw size={15} />} onClick={() => onAction("regenerate")}>
        Rigenera da zero
      </Button>
      <Button size="sm" variant="ghost" iconOnly icon={<Expand size={15} />} onClick={() => onAction("open")}>
        Confronta
      </Button>
      {current.reviewStatus === "approved" && current.metadata.mock === false && (
        <Button size="sm" variant="ghost" iconOnly icon={<FlaskConical size={15} />} onClick={() => onAction("training")}>
          Dataset training
        </Button>
      )}
      <Button
        size="sm"
        variant={current.reviewStatus === "approved" ? "primary" : "ghost"}
        iconOnly
        icon={<Download size={15} />}
        onClick={() => onAction("export")}
      >
        Esporta
      </Button>
    </div>
  );
}
