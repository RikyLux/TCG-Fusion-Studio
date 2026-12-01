import { Images } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useGallery } from "../../api/hooks";
import type { GalleryFusion, ProviderId, ReviewStatus } from "../../api/types";
import { EmptyState } from "../../components/ui/EmptyState";
import { Segmented } from "../../components/ui/Segmented";
import { Spinner } from "../../components/ui/Spinner";
import { providerLabel } from "../../lib/format";
import { CompareDialog } from "./CompareDialog";
import { EditDialog, ExportDialog, RegenerateDialog, TrainingSampleDialog } from "./dialogs";
import type { LineageAction } from "./LineageCard";
import { SpriteCollectionCard, SpriteCollectionDialog, type GalleryImage } from "./SpriteCollection";

type ReviewFilter = ReviewStatus | "all";
type ProviderFilter = ProviderId | "all";

function collection(group: GalleryFusion, review: ReviewFilter, provider: ProviderFilter) {
  const images: GalleryImage[] = [];
  let hasUnfinishedJobs = false;
  for (const idea of group.ideas) {
    const jobs = new Map(idea.jobs.map((job) => [job.id, job]));
    for (const illustration of idea.illustrations) {
      const job = jobs.get(illustration.jobId);
      if (job && (review === "all" || illustration.reviewStatus === review) && (provider === "all" || job.provider === provider)) {
        images.push({ illustration, idea, job });
      }
    }
    hasUnfinishedJobs ||= (review === "all" || review === "pending") && idea.jobs.some((job) =>
      job.status !== "completed" && (provider === "all" || job.provider === provider));
  }
  images.sort((a, b) => b.illustration.createdAt.localeCompare(a.illustration.createdAt));
  return { group, images, visible: images.length > 0 || hasUnfinishedJobs };
}

export function GalleryPage() {
  const { data, isLoading, error } = useGallery();
  const [params, setParams] = useSearchParams();
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>("all");
  const [providerFilter, setProviderFilter] = useState<ProviderFilter>("all");
  const [dialog, setDialog] = useState<{ action: LineageAction; ideaId: string; imageId: string } | null>(null);
  const [selectedImageId, setSelectedImageId] = useState<string>();
  const collections = useMemo(() => data?.map((group) => collection(group, reviewFilter, providerFilter)) ?? [], [data, reviewFilter, providerFilter]);
  const active = collections.find(({ group }) => group.sprite.id === params.get("sprite"));
  const idea = active?.group.ideas.find((item) => item.id === dialog?.ideaId);
  const illustration = idea?.illustrations.find((item) => item.id === dialog?.imageId);
  const job = idea?.jobs.find((item) => item.id === illustration?.jobId);
  const closeAction = useCallback(() => setDialog(null), []);
  const closeCollection = useCallback(() => {
    closeAction();
    setSelectedImageId(undefined);
    setParams({}, { replace: true });
  }, [closeAction, setParams]);

  return (
    <div className="page gallery">
      <header className="page__header">
        <h1>Galleria</h1>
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
              ...(Object.keys(providerLabel) as ProviderId[]).map((provider) => ({ value: provider, label: providerLabel[provider] })),
            ]}
          />
        </div>
      </header>

      {isLoading && <div className="page--center"><Spinner size={28} /></div>}
      {error && <p className="callout callout--danger">{error.message}</p>}
      {data && collections.every(({ visible }) => !visible) && (
        <EmptyState
          icon={<Images size={32} />}
          title={data.length ? "Nessun risultato per questi filtri" : "Nessuna illustrazione ancora"}
          action={data.length ? undefined : <Link to="/" className="btn btn--primary btn--md">Vai all'Explorer</Link>}
        />
      )}

      <div className="gallery__collections">
        {collections.filter(({ visible }) => visible).map(({ group, images }) => (
          <SpriteCollectionCard key={group.sprite.id} group={group} images={images} onOpen={(id) => {
            setSelectedImageId(id);
            setParams({ sprite: group.sprite.id }, { replace: true });
          }} />
        ))}
      </div>

      {active && dialog && illustration && idea && job ? (
        <>
          {dialog.action === "open" && <CompareDialog illustration={illustration} idea={idea} fusion={active.group.fusion} sprite={active.group.sprite} onClose={closeAction} />}
          {dialog.action === "edit" && <EditDialog illustration={illustration} job={job} onClose={closeAction} />}
          {dialog.action === "regenerate" && <RegenerateDialog illustration={illustration} job={job} idea={idea} onClose={closeAction} />}
          {dialog.action === "export" && <ExportDialog illustration={illustration} onClose={closeAction} />}
          {dialog.action === "training" && <TrainingSampleDialog illustration={illustration} onClose={closeAction} />}
        </>
      ) : active && (
        <SpriteCollectionDialog key={active.group.sprite.id} group={active.group} images={active.images} initialImageId={selectedImageId}
          onClose={closeCollection} onAction={(action, image) => {
            setSelectedImageId(image.illustration.id);
            setDialog({ action, ideaId: image.idea.id, imageId: image.illustration.id });
          }} />
      )}
    </div>
  );
}
