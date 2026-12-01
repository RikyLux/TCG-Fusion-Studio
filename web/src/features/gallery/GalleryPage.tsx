import { Bot, Images, PenLine, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useGallery } from "../../api/hooks";
import type { FusionSprite, GalleryFusion, GalleryIdea, Illustration, ProviderId, ReviewStatus, VariantKind } from "../../api/types";
import { SpriteImage } from "../../components/SpriteImage";
import { Badge } from "../../components/ui/Badge";
import { EmptyState } from "../../components/ui/EmptyState";
import { Segmented } from "../../components/ui/Segmented";
import { Spinner } from "../../components/ui/Spinner";
import { formatArtists, formatSpriteId, providerLabel, timeAgo, variantLabel } from "../../lib/format";
import { CompareDialog } from "./CompareDialog";
import { EditDialog, ExportDialog, RegenerateDialog } from "./dialogs";
import { buildLineages, matchesReviewFilter } from "./lineage";
import { LineageCard, type LineageAction } from "./LineageCard";

type ReviewFilter = ReviewStatus | "all";
type ProviderFilter = ProviderId | "all";

interface ActiveDialog {
  action: LineageAction;
  illustration: Illustration;
  idea: GalleryIdea;
  sprite: FusionSprite;
}

const DIRECTION_LABELS: Array<[keyof GalleryIdea["direction"], string]> = [
  ["style", "Stile"],
  ["background", "Sfondo"],
  ["mood", "Atmosfera"],
  ["lighting", "Luce"],
  ["pose", "Posa"],
];

function IdeaSection({
  idea,
  sprite,
  reviewFilter,
  providerFilter,
  onAction,
}: {
  idea: GalleryIdea;
  sprite: FusionSprite;
  reviewFilter: ReviewFilter;
  providerFilter: ProviderFilter;
  onAction: (dialog: ActiveDialog) => void;
}) {
  const lineages = useMemo(() => buildLineages(idea), [idea]);
  const visible = lineages.filter((l) => matchesReviewFilter(l, reviewFilter) && (providerFilter === "all" || l.provider === providerFilter));
  if (visible.length === 0) return null;

  const variants = [...new Set(visible.map((l) => l.variant))] as VariantKind[];
  const providers = (["google", "openai"] as const).filter((p) => visible.some((l) => l.provider === p));
  const tags = DIRECTION_LABELS.filter(([key]) => idea.direction[key]);

  return (
    <section className="idea-section">
      <header className="idea-section__header">
        <h3>
          {idea.mode === "auto" ? <Bot size={16} /> : <PenLine size={16} />} {idea.title}
        </h3>
        <span className="muted small">{timeAgo(idea.createdAt)}</span>
        <div className="idea-section__tags">
          {tags.map(([key, label]) => (
            <span key={key} className="tag" title={label}>
              {idea.direction[key]}
            </span>
          ))}
        </div>
      </header>

      {variants.map((variant) => (
        <div key={variant} className="variant-row">
          <div className="variant-row__label">
            <Badge tone={variant === "creative" ? "info" : "accent"} icon={variant === "creative" ? <Sparkles size={12} /> : <PenLine size={12} />}>
              {variantLabel[variant]}
            </Badge>
          </div>
          <div className="variant-row__columns" style={{ gridTemplateColumns: `repeat(${providers.length}, minmax(0, 1fr))` }}>
            {providers.map((provider) => (
              <div key={provider} className="provider-column">
                <h4 className="provider-column__title">{providerLabel[provider]}</h4>
                <div className="provider-column__cards">
                  {visible
                    .filter((l) => l.variant === variant && l.provider === provider)
                    .map((lineage) => (
                      <LineageCard
                        key={lineage.id}
                        lineage={lineage}
                        onAction={(action, illustration) => onAction({ action, illustration, idea, sprite })}
                      />
                    ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}

function FusionGroup({ group, ...rest }: { group: GalleryFusion; reviewFilter: ReviewFilter; providerFilter: ProviderFilter; onAction: (d: ActiveDialog) => void }) {
  const approved = group.ideas.flatMap((i) => i.illustrations).filter((i) => i.reviewStatus === "approved").length;
  return (
    <section className="fusion-group">
      <header className="fusion-group__header">
        <SpriteImage src={group.sprite.url} alt={group.fusion.name} size={72} className="fusion-group__sprite" />
        <div>
          <h2>{group.fusion.name}</h2>
          <p className="muted small">
            {group.fusion.head.name} + {group.fusion.body.name} · <span className="mono">{formatSpriteId(group.sprite.id)}</span> · {formatArtists(group.sprite.artists)}
          </p>
        </div>
        <div className="fusion-group__stats">
          <Badge>{group.ideas.length} {group.ideas.length === 1 ? "idea" : "idee"}</Badge>
          {approved > 0 && <Badge tone="success">{approved} approvate</Badge>}
        </div>
      </header>
      {group.ideas.map((idea) => (
        <IdeaSection key={idea.id} idea={idea} sprite={group.sprite} {...rest} />
      ))}
    </section>
  );
}

export function GalleryPage() {
  const { data, isLoading, error } = useGallery();
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>("all");
  const [providerFilter, setProviderFilter] = useState<ProviderFilter>("all");
  const [dialog, setDialog] = useState<ActiveDialog | null>(null);

  // Il dialogo legge sempre i dati più recenti della galleria (nuove versioni, stato di revisione).
  const freshIdea = dialog && data?.flatMap((g) => g.ideas).find((i) => i.id === dialog.idea.id);
  const freshIllustration = freshIdea?.illustrations.find((i) => i.id === dialog?.illustration.id) ?? dialog?.illustration;
  const dialogJob = freshIdea?.jobs.find((j) => j.id === freshIllustration?.jobId);
  const close = () => setDialog(null);

  return (
    <div className="page gallery">
      <header className="page__header">
        <div>
          <span className="eyebrow">Results Gallery</span>
          <h1>Revisione illustrazioni</h1>
        </div>
        <div className="gallery__filters">
          <Segmented
            size="sm"
            label="Filtro revisione"
            value={reviewFilter}
            onChange={setReviewFilter}
            options={[
              { value: "all", label: "Tutte" },
              { value: "pending", label: "Da revisionare" },
              { value: "approved", label: "Approvate" },
              { value: "rejected", label: "Scartate" },
            ]}
          />
          <Segmented
            size="sm"
            label="Filtro provider"
            value={providerFilter}
            onChange={setProviderFilter}
            options={[
              { value: "all", label: "Tutti" },
              { value: "google", label: "Google" },
              { value: "openai", label: "OpenAI" },
            ]}
          />
        </div>
      </header>

      {isLoading && (
        <div className="page--center">
          <Spinner size={28} />
        </div>
      )}
      {error && <p className="callout callout--danger">{error.message}</p>}
      {data && data.length === 0 && (
        <EmptyState
          icon={<Images size={32} />}
          title="Nessuna illustrazione ancora"
          action={
            <Link to="/" className="btn btn--primary btn--md">
              <span>Vai all'Explorer</span>
            </Link>
          }
        >
          Accetta una fusione e metti in coda le prime idee: i risultati compariranno qui man mano che sono pronti.
        </EmptyState>
      )}

      {data?.map((group) => (
        <FusionGroup key={group.sprite.id} group={group} reviewFilter={reviewFilter} providerFilter={providerFilter} onAction={setDialog} />
      ))}

      {dialog && freshIllustration && freshIdea && dialogJob && (
        <>
          {dialog.action === "open" && <CompareDialog illustration={freshIllustration} idea={freshIdea} sprite={dialog.sprite} onClose={close} />}
          {dialog.action === "edit" && <EditDialog illustration={freshIllustration} job={dialogJob} onClose={close} />}
          {dialog.action === "regenerate" && <RegenerateDialog illustration={freshIllustration} job={dialogJob} idea={freshIdea} onClose={close} />}
          {dialog.action === "export" && <ExportDialog illustration={freshIllustration} onClose={close} />}
        </>
      )}
    </div>
  );
}
