import clsx from "clsx";
import { Bot, CheckCircle2, ChevronDown, PenLine, ShieldAlert, Trash2, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { ArtConcept, LoraAdapter, PromptConflict, ProviderStatus, VariantKind } from "../../api/types";
import { defaultPixAI, validPixAI } from "../../components/PixAIFields";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Segmented } from "../../components/ui/Segmented";
import { Stepper } from "../../components/ui/Stepper";
import { formatCost, providerLabel, selectedProviders, variantLabel } from "../../lib/format";
import { DirectionFields } from "./DirectionFields";
import { effectiveVariants, hasDirection, plannedJobCount, toIdeaInput, type IdeaDraft } from "./ideaDraft";
import { LoraOptions } from "./LoraOptions";
import { usePromptPreview } from "./usePromptPreview";

interface IdeaCardProps {
  index: number;
  draft: IdeaDraft;
  concepts: ArtConcept[];
  lockedFeatures: string[];
  providers: ProviderStatus[];
  adapters: LoraAdapter[];
  active: boolean;
  canRemove: boolean;
  onActivate: () => void;
  onChange: (patch: Partial<IdeaDraft>) => void;
  onRemove: () => void;
  onBlockingChange: (blocking: boolean) => void;
}

export function IdeaCard({ index, draft, concepts, lockedFeatures, providers, adapters, active, canRemove, onActivate, onChange, onRemove, onBlockingChange }: IdeaCardProps) {
  const [showPrompt, setShowPrompt] = useState(false);
  const selected = selectedProviders(draft.providers);
  const invalidPixAI = selected.includes("pixai") && !validPixAI(draft.pixai ?? defaultPixAI);
  const input = useMemo(() => {
    const idea = toIdeaInput(draft, { concepts, lockedFeatures });
    return invalidPixAI ? { ...idea, providers: [] } : idea;
  }, [draft, concepts, lockedFeatures, invalidPixAI]);
  const preview = usePromptPreview(input);
  const variants = effectiveVariants(draft);
  const jobCount = plannedJobCount(draft);
  const locked = draft.status === "submitting" || draft.status === "submitted";

  const blocking = preview.conflicts.filter((c) => !c.overridable || !draft.acceptedConflicts.includes(c.id));
  const isBlocking = blocking.length > 0 || invalidPixAI || !!preview.error || (preview.loading && selected.includes("flux"));
  useEffect(() => onBlockingChange(isBlocking), [isBlocking, onBlockingChange]);

  const toggleVariant = (variant: VariantKind) => {
    const next = draft.variants.includes(variant) ? draft.variants.filter((v) => v !== variant) : [...draft.variants, variant];
    if (next.length) onChange({ variants: next });
  };

  const toggleConflict = (conflict: PromptConflict) =>
    onChange({
      acceptedConflicts: draft.acceptedConflicts.includes(conflict.id)
        ? draft.acceptedConflicts.filter((id) => id !== conflict.id)
        : [...draft.acceptedConflicts, conflict.id],
    });

  const toggleAutoConcept = (i: number) => {
    const next = draft.autoConceptIndexes.includes(i) ? draft.autoConceptIndexes.filter((x) => x !== i) : [...draft.autoConceptIndexes, i];
    // Un concept diverso per ogni immagine: la quantità segue i concept selezionati.
    onChange({ autoConceptIndexes: next, quantity: next.length ? Math.min(4, next.length) : draft.quantity });
  };

  return (
    <article
      className={clsx("idea-card", active && "is-active", draft.status === "submitted" && "is-submitted")}
      onFocusCapture={onActivate}
      onClick={onActivate}
      aria-label={`Idea ${index + 1}`}
    >
      <header className="idea-card__header">
        <span className="idea-card__index">{index + 1}</span>
        <input
          className="idea-card__title"
          value={draft.title}
          onChange={(e) => onChange({ title: e.target.value })}
          placeholder={draft.mode === "auto" ? "Idea automatica" : `Idea ${index + 1}`}
          maxLength={80}
          disabled={locked}
          aria-label="Titolo dell'idea"
        />
        {draft.status === "submitted" ? (
          <Badge tone="success" icon={<CheckCircle2 size={12} />}>
            In coda
          </Badge>
        ) : (
          <Badge tone="accent">
            {jobCount} {jobCount === 1 ? "immagine" : "immagini"}
          </Badge>
        )}
        {canRemove && !locked && (
          <Button variant="ghost" size="sm" iconOnly icon={<Trash2 size={15} />} onClick={onRemove}>
            Rimuovi idea
          </Button>
        )}
      </header>

      <fieldset className="idea-card__body" disabled={locked}>
        <Segmented
          label="Modalità"
          value={draft.mode}
          onChange={(mode) => onChange({ mode })}
          options={[
            { value: "custom", label: <><PenLine size={14} /> Guidata da me</> },
            { value: "auto", label: <><Bot size={14} /> Decide l'AI</> },
          ]}
        />

        {draft.mode === "custom" ? (
          <DirectionFields value={draft.direction} onChange={(direction) => onChange({ direction })} />
        ) : (
          <div className="auto-mode">
            <p className="muted">
              L'AI sceglie stile, ambientazione, posa e luce in autonomia, senza usare le tue preferenze.
              {concepts.length > 0 ? " Puoi assegnare un concept autonomo diverso a ogni immagine:" : " Analizza lo sprite per ottenere concept autonomi da assegnare."}
            </p>
            {concepts.length > 0 && (
              <div className="auto-mode__concepts">
                {concepts.map((concept, i) => (
                  <label key={concept.title} className={clsx("check-card", draft.autoConceptIndexes.includes(i) && "is-checked")}>
                    <input type="checkbox" checked={draft.autoConceptIndexes.includes(i)} onChange={() => toggleAutoConcept(i)} />
                    <span>
                      <strong>{concept.title}</strong>
                      <small>{concept.summary}</small>
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="idea-card__options">
          {draft.mode === "custom" && (
            <div className="option">
              <span className="field__label">Varianti</span>
              <div className="toggle-row">
                {(["creative", "guided"] as const).map((variant) => (
                  <label key={variant} className={clsx("toggle", draft.variants.includes(variant) && "is-on", !variants.includes(variant) && "is-inactive")}>
                    <input type="checkbox" checked={draft.variants.includes(variant)} onChange={() => toggleVariant(variant)} />
                    {variantLabel[variant]}
                  </label>
                ))}
              </div>
              {!hasDirection(draft.direction) && <small className="muted">Senza indicazioni viene generata solo la variante AI Creative.</small>}
            </div>
          )}
          <div className="option">
            <span className="field__label">Immagini per variante</span>
            <Stepper value={draft.quantity} min={1} max={4} onChange={(quantity) => onChange({ quantity })} label="Quantità" />
          </div>
        </div>

        <LoraOptions draft={draft} providers={providers} adapters={adapters} onChange={onChange} disabled={locked} />
        {preview.error && <p className="callout callout--danger small">{preview.error}</p>}
        {preview.conflicts.length > 0 && (
          <div className="conflicts" role="alert">
            {preview.conflicts.map((conflict) => (
              <div key={conflict.id} className={clsx("conflict", conflict.overridable ? "conflict--soft" : "conflict--hard")}>
                {conflict.overridable ? <TriangleAlert size={16} /> : <ShieldAlert size={16} />}
                <div>
                  <p>{conflict.message}</p>
                  {conflict.overridable ? (
                    <label className="conflict__override">
                      <input type="checkbox" checked={draft.acceptedConflicts.includes(conflict.id)} onChange={() => toggleConflict(conflict)} />
                      Procedi comunque (override intenzionale)
                    </label>
                  ) : (
                    <small>Vincolo non modificabile.</small>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </fieldset>

      {draft.error && <p className="callout callout--danger">{draft.error}</p>}

      <button type="button" className="disclosure" onClick={() => setShowPrompt((s) => !s)} aria-expanded={showPrompt}>
        <ChevronDown size={16} className="disclosure__icon" />
        Anteprima prompt finale
        <span className="muted">
          ({variants.map((v) => variantLabel[v]).join(" + ")}{selected.length > 0 ? ` · ${selected.map((id) => providerLabel[id]).join(" + ")}` : ""})
        </span>
      </button>
      {showPrompt && (
        <div className={clsx("prompt-preview", preview.loading && "is-loading")}>
          {preview.prompts
            .filter((p, i, all) => all.findIndex((q) => q.prompt === p.prompt) === i)
            .map((p, i) => (
              <div key={`${p.variant}-${i}`} className="prompt-preview__item">
                <div className="prompt-preview__head">
                  <Badge tone={p.variant === "creative" ? "info" : "accent"}>{variantLabel[p.variant]}</Badge>
                  <span className="muted small">
                    {preview.prompts.filter((item) => item.prompt === p.prompt && item.variant === p.variant)
                      .map((item) => `${providerLabel[item.provider]}${item.costEstimate == null ? "" : ` ${formatCost(item.costEstimate)}/immagine`}`)
                      .filter((label, index, list) => list.indexOf(label) === index).join(" · ")} · {p.promptVersion}
                  </span>
                </div>
                <pre>{p.prompt}</pre>
              </div>
            ))}
        </div>
      )}
    </article>
  );
}
