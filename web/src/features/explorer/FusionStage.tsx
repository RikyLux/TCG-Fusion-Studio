import clsx from "clsx";
import { ChevronLeft, ChevronRight, ImageOff, Palette } from "lucide-react";
import { useState } from "react";
import { ApiError } from "../../api/client";
import type { Fusion, FusionSprite } from "../../api/types";
import { SpriteImage } from "../../components/SpriteImage";
import { Button } from "../../components/ui/Button";
import { Spinner } from "../../components/ui/Spinner";
import { formatArtists, formatSpriteId, formatSpriteVariant } from "../../lib/format";

interface FusionStageProps {
  fusion: Fusion | undefined;
  sprite: FusionSprite | undefined;
  loading: boolean;
  error: Error | null;
  onSelectSprite: (id: string) => void;
}

const VARIANTS_PER_PAGE = 6;

export function FusionStage({ fusion, sprite, loading, error, onSelectSprite }: FusionStageProps) {
  const missing = error instanceof ApiError && error.code === "fusion_sprite_missing";
  const [navigation, setNavigation] = useState<{ spriteId: string; page: number }>();
  const sprites = fusion?.sprites ?? [];
  const selectedIndex = Math.max(0, sprites.findIndex((entry) => entry.id === sprite?.id));
  const pageCount = Math.ceil(sprites.length / VARIANTS_PER_PAGE);
  const selectedPage = Math.floor(selectedIndex / VARIANTS_PER_PAGE);
  const page = navigation && navigation.spriteId === sprite?.id ? Math.min(navigation.page, pageCount - 1) : selectedPage;
  const start = page * VARIANTS_PER_PAGE;

  return (
    <section className="stage" aria-live="polite" aria-busy={loading}>
      <div className="stage__holo" aria-hidden />
      <div className="stage__frame">
        {loading && (
          <div className="stage__placeholder">
            <Spinner size={28} />
          </div>
        )}
        {!loading && error && (
          <div className="stage__placeholder stage__placeholder--error">
            <ImageOff size={36} />
            <strong>{missing ? "Nessuno sprite per questa coppia" : "Impossibile caricare la fusione"}</strong>
            <p>{missing ? "La sorgente non contiene uno sprite per questa combinazione: prova a invertire o cambiare un lato." : error.message}</p>
          </div>
        )}
        {!loading && !error && sprite && fusion && (
          <SpriteImage key={sprite.id} src={sprite.url} alt={`Sprite della fusione ${fusion.name}`} className="stage__sprite" />
        )}
      </div>

      <div className="stage__meta">
        <span className="eyebrow">Fusione</span>
        <h2 className="stage__name">{fusion?.name ?? (missing ? "—" : " ")}</h2>
        {fusion && sprite && (
          <p className="stage__credits">
            <Palette size={14} />
            <span className={clsx(!sprite.artists?.length && "muted")}>{formatArtists(sprite.artists)}</span>
            <span className="mono muted">· {formatSpriteId(sprite.id)}</span>
          </p>
        )}
      </div>

      {sprite && sprites.length > 1 && (
        <div className="variants">
          <div className="variants__heading">
            <span>Varianti <span className="muted">{sprites.length}</span></span>
            {pageCount > 1 && <span className="mono muted">{page + 1} / {pageCount}</span>}
          </div>
          <div className="variants__row">
            {pageCount > 1 && (
              <Button iconOnly size="sm" variant="ghost" icon={<ChevronLeft size={17} />} disabled={page === 0}
                onClick={() => setNavigation({ spriteId: sprite.id, page: page - 1 })}>Varianti precedenti</Button>
            )}
            <div className="variants__list" role="group" aria-label="Sprite alternativi">
              {sprites.slice(start, start + VARIANTS_PER_PAGE).map((s, index) => {
                const label = formatSpriteVariant(s, start + index === 0);
                const badge = label === "Principale" ? "Main" : s.variant === "-auto" ? "Auto" : s.variant.toUpperCase() || "—";
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={s.id === sprite.id}
                    aria-label={label}
                    className={clsx("variants__item", s.id === sprite.id && "is-active")}
                    onClick={() => onSelectSprite(s.id)}
                    title={`${label} — ${formatArtists(s.artists)}`}
                  >
                    <SpriteImage src={s.url} alt="" />
                    <span>{badge}</span>
                  </button>
                );
              })}
            </div>
            {pageCount > 1 && (
              <Button iconOnly size="sm" variant="ghost" icon={<ChevronRight size={17} />} disabled={page + 1 >= pageCount}
                onClick={() => setNavigation({ spriteId: sprite.id, page: page + 1 })}>Varianti successive</Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
