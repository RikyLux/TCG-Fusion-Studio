import { Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import type { Fusion, FusionSprite } from "../../api/types";
import { SpriteImage } from "../../components/SpriteImage";
import { formatArtists, formatSpriteId } from "../../lib/format";

export function GalleryFusionHeader({ fusion, sprite }: { fusion: Fusion; sprite: FusionSprite }) {
  return (
    <div className="sprite-viewer__header">
      <div>
        <strong>{fusion.head.name} + {fusion.body.name}</strong>
        <p className="muted small">{formatSpriteId(sprite.id)} · {formatArtists(sprite.artists)}</p>
      </div>
      <div className="sprite-viewer__header-actions">
        <div className="sprite-viewer__equation" role="img" aria-label={`${fusion.head.name} più ${fusion.body.name} uguale ${fusion.name}`}>
          <SpriteImage src={fusion.head.spriteUrl} alt="" size={48} />
          <span aria-hidden="true">+</span>
          <SpriteImage src={fusion.body.spriteUrl} alt="" size={48} />
          <span aria-hidden="true">=</span>
          <SpriteImage src={sprite.url} alt="" size={58} />
        </div>
        <Link to={`/studio/${encodeURIComponent(sprite.id)}`} className="btn btn--primary btn--sm">
          <Sparkles size={16} /> <span>Riapri creazione</span>
        </Link>
      </div>
    </div>
  );
}
