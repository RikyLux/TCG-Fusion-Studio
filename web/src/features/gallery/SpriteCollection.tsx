import { ChevronLeft, ChevronRight, Images, Sparkles } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { GalleryFusion, GalleryIdea, Illustration, Job } from "../../api/types";
import { SpriteImage } from "../../components/SpriteImage";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Modal } from "../../components/ui/Modal";
import { formatSpriteId, providerLabel, reviewLabel, variantLabel } from "../../lib/format";
import { GalleryFusionHeader } from "./GalleryFusionHeader";
import { IllustrationActions, LineageCard, type LineageAction } from "./LineageCard";
import { buildLineages } from "./lineage";

export interface GalleryImage {
  illustration: Illustration;
  idea: GalleryIdea;
  job: Job;
}

const studioHref = (group: GalleryFusion) => `/studio/${encodeURIComponent(group.sprite.id)}`;
const describe = ({ idea, job, illustration }: GalleryImage) =>
  `${idea.title} · ${providerLabel[job.provider]} · v${illustration.version}`;

export function SpriteCollectionCard({ group, images, onOpen }: {
  group: GalleryFusion;
  images: GalleryImage[];
  onOpen: (imageId?: string) => void;
}) {
  const cover = images[0]?.illustration;
  const active = group.ideas.flatMap((idea) => idea.jobs).filter((job) => job.status === "queued" || job.status === "running").length;
  return (
    <article className="sprite-collection">
      <div className="sprite-collection__media">
        <button className="sprite-collection__cover" type="button" onClick={() => onOpen()} aria-label={`Apri raccolta ${group.fusion.name}`}>
          {cover ? <img src={cover.url} alt="" loading="lazy" /> : <Images size={40} className="muted" />}
          <span className="sprite-collection__reference" title="Sprite originale">
            <SpriteImage src={group.sprite.url} alt="Sprite originale" size={58} />
          </span>
          <span className="sprite-collection__count"><Images size={15} /> {images.length} {images.length === 1 ? "immagine" : "immagini"}</span>
        </button>
        {images.length > 1 && (
          <div className="sprite-collection__preview" aria-label="Anteprime della raccolta">
            {images.map((image) => (
              <button type="button" key={image.illustration.id} onClick={() => onOpen(image.illustration.id)} aria-label={describe(image)} title={describe(image)}>
                <img src={image.illustration.url} alt="" loading="lazy" />
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="sprite-collection__footer">
        <div>
          <h2>{group.fusion.name}</h2>
          <p className="muted small">{formatSpriteId(group.sprite.id)}{active > 0 && ` · ${active} in coda o in corso`}</p>
        </div>
        <Link to={studioHref(group)} className="btn btn--ghost btn--sm btn--icon" title="Riapri creazione" aria-label={`Riapri creazione per ${group.fusion.name}`}>
          <Sparkles size={16} />
        </Link>
      </div>
    </article>
  );
}

export function SpriteCollectionDialog({ group, images, initialImageId, onClose, onAction }: {
  group: GalleryFusion;
  images: GalleryImage[];
  initialImageId?: string;
  onClose: () => void;
  onAction: (action: LineageAction, image: GalleryImage) => void;
}) {
  const [selectedId, setSelectedId] = useState(initialImageId);
  const [showJobs, setShowJobs] = useState(images.length === 0);
  const index = Math.max(0, images.findIndex(({ illustration }) => illustration.id === selectedId));
  const current = images[index];
  const move = (offset: number) => {
    const next = images[index + offset];
    if (next) setSelectedId(next.illustration.id);
  };
  return (
    <Modal open onClose={onClose} size="full" title={group.fusion.name}>
      <GalleryFusionHeader fusion={group.fusion} sprite={group.sprite} />
      {current ? (
        <div className="sprite-viewer__content">
          <figure className="sprite-viewer__figure">
            <a href={current.illustration.url} target="_blank" rel="noreferrer" aria-label="Apri immagine a risoluzione originale">
              <img src={current.illustration.url} alt={describe(current)} />
            </a>
            <figcaption className="sprite-viewer__caption">
              <span>{describe(current)} · {variantLabel[current.job.variant]}</span>
              <Badge>{reviewLabel[current.illustration.reviewStatus]}</Badge>
            </figcaption>
            <IllustrationActions illustration={current.illustration} onAction={(action) => onAction(action, current)} />
          </figure>
          <div className="sprite-viewer__sidebar">
            <div className="sprite-viewer__navigation">
              <Button size="sm" iconOnly icon={<ChevronLeft size={17} />} disabled={index === 0} onClick={() => move(-1)}>Immagine precedente</Button>
              <span className="mono small" role="status">{index + 1} / {images.length}</span>
              <Button size="sm" iconOnly icon={<ChevronRight size={17} />} disabled={index === images.length - 1} onClick={() => move(1)}>Immagine successiva</Button>
            </div>
            <div className="sprite-viewer__thumbs">
              {images.map((image) => (
                <button key={image.illustration.id} className="compare__thumb" type="button"
                  aria-pressed={image === current} aria-label={describe(image)} title={describe(image)}
                  onClick={() => setSelectedId(image.illustration.id)}>
                  <img src={image.illustration.url} alt="" loading="lazy" />
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : <p className="muted">Nessuna immagine corrisponde ai filtri di questa raccolta.</p>}
      <Button className="sprite-viewer__jobs-toggle" variant="ghost" aria-expanded={showJobs} onClick={() => setShowJobs((value) => !value)}>
        {showJobs ? "Nascondi idee, versioni e job" : "Mostra idee, versioni e job"}
      </Button>
      {showJobs && group.ideas.map((idea) => (
        <section key={idea.id} className="idea-section">
          <header className="idea-section__header"><h3>{idea.title}</h3></header>
          <div className="provider-column__cards">
            {buildLineages(idea).map((lineage) => (
              <LineageCard key={lineage.id} lineage={lineage} onAction={(action, illustration) => {
                const job = idea.jobs.find((entry) => entry.id === illustration.jobId);
                if (job) onAction(action, { illustration, idea, job });
              }} />
            ))}
          </div>
        </section>
      ))}
    </Modal>
  );
}
