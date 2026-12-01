import clsx from "clsx";
import { useMemo, useState } from "react";
import type { Fusion, FusionSprite, GalleryIdea, Illustration, Job } from "../../api/types";
import { SpriteImage } from "../../components/SpriteImage";
import { Badge } from "../../components/ui/Badge";
import { Modal } from "../../components/ui/Modal";
import { formatCost, formatPixAICredits, formatSpriteId, providerLabel, reviewLabel, variantLabel } from "../../lib/format";
import { GalleryFusionHeader } from "./GalleryFusionHeader";

interface CompareDialogProps {
  illustration: Illustration;
  idea: GalleryIdea;
  fusion: Fusion;
  sprite: FusionSprite;
  onClose: () => void;
}

type Target = { kind: "sprite" } | { kind: "illustration"; id: string };

/** Immagine a risoluzione piena affiancata allo sprite o a un'altra variante della stessa idea. */
export function CompareDialog({ illustration, idea, fusion, sprite, onClose }: CompareDialogProps) {
  const [target, setTarget] = useState<Target>({ kind: "sprite" });
  const jobsById = useMemo(() => new Map(idea.jobs.map((j) => [j.id, j])), [idea.jobs]);
  const job = jobsById.get(illustration.jobId) as Job;
  const others = idea.illustrations.filter((i) => i.id !== illustration.id);
  const compared = target.kind === "illustration" ? idea.illustrations.find((i) => i.id === target.id) : undefined;
  const comparedJob = compared ? jobsById.get(compared.jobId) : undefined;

  const describe = (ill: Illustration) => {
    const j = jobsById.get(ill.jobId);
    return j ? `${providerLabel[j.provider]} · ${variantLabel[j.variant]} · v${ill.version}` : `v${ill.version}`;
  };

  return (
    <Modal open size="full" onClose={onClose} title={`${idea.title} — ${describe(illustration)}`}>
      <GalleryFusionHeader fusion={fusion} sprite={sprite} />
      <div className="compare">
        <div className="compare__panes">
          <figure className="compare__pane">
            <img src={illustration.url} alt={describe(illustration)} />
            <figcaption>
              {describe(illustration)} <Badge>{reviewLabel[illustration.reviewStatus]}</Badge>
            </figcaption>
          </figure>
          <figure className="compare__pane">
            {compared ? (
              <img src={compared.url} alt={describe(compared)} />
            ) : (
              <SpriteImage src={sprite.url} alt="Sprite di riferimento" className="compare__sprite" />
            )}
            <figcaption>{compared ? describe(compared) : `Sprite di riferimento ${formatSpriteId(sprite.id)}`}</figcaption>
          </figure>
        </div>

        <aside className="compare__aside">
          <h4 className="subhead">Confronta con</h4>
          <div className="compare__targets">
            <button
              type="button"
              className={clsx("compare__thumb", target.kind === "sprite" && "is-active")}
              onClick={() => setTarget({ kind: "sprite" })}
              title="Sprite di riferimento"
            >
              <SpriteImage src={sprite.url} alt="Sprite" />
            </button>
            {others.map((ill) => (
              <button
                key={ill.id}
                type="button"
                className={clsx("compare__thumb", target.kind === "illustration" && target.id === ill.id && "is-active")}
                onClick={() => setTarget({ kind: "illustration", id: ill.id })}
                title={describe(ill)}
              >
                <img src={ill.url} alt={describe(ill)} loading="lazy" />
              </button>
            ))}
          </div>

          {[{ ill: illustration, j: job }, ...(compared && comparedJob ? [{ ill: compared, j: comparedJob }] : [])].map(({ ill, j }) => (
            <details key={ill.id} className="compare__details" open={ill.id === illustration.id}>
              <summary>{describe(ill)}</summary>
              <dl>
                <div>
                  <dt>Modello</dt>
                  <dd className="mono">{String(ill.metadata.model ?? j.model)}</dd>
                </div>
                <div>
                  <dt>Tipo</dt>
                  <dd>{j.kind === "generate" ? "Generazione" : j.kind === "edit" ? "Modifica" : "Rigenerazione"}</dd>
                </div>
                <div>
                  <dt>Risoluzione</dt>
                  <dd>{ill.width && ill.height ? `${ill.width} × ${ill.height}` : "n/d"}</dd>
                </div>
                <div>
                  <dt>{j.provider === "pixai" ? "Crediti usati" : typeof ill.metadata.actualCost === "number" ? "Costo effettivo" : "Costo stimato"}</dt>
                  <dd>{j.provider === "pixai" && typeof ill.metadata.creditsUsed === "number" ? formatPixAICredits(ill.metadata.creditsUsed)
                    : formatCost(typeof ill.metadata.actualCost === "number" ? ill.metadata.actualCost : j.costEstimate)}</dd>
                </div>
                {!!j.pixai?.loras.length && <div>
                  <dt>LoRA PixAI</dt>
                  <dd>{j.pixai.loras.map(({ versionId, weight }) => `${versionId} · ×${weight}`).join(" + ")}</dd>
                </div>}
                {j.flux && <div>
                  <dt>LoRA</dt>
                  <dd>{j.flux.weights.length
                    ? j.flux.weights.map((adapter) => `${adapter.name} ${adapter.version} · ×${adapter.scale}`).join(" + ")
                    : "Senza LoRA"}</dd>
                </div>}
                <div>
                  <dt>Riferimenti</dt>
                  <dd className="mono small">{j.refs.join(", ")}</dd>
                </div>
                <div>
                  <dt>Prompt</dt>
                  <dd className="mono small muted">{j.promptVersion}</dd>
                </div>
              </dl>
              <pre className="compare__prompt">{j.prompt}</pre>
            </details>
          ))}
        </aside>
      </div>
    </Modal>
  );
}
