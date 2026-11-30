import clsx from "clsx";
import { ImageOff, Palette } from "lucide-react";
import { ApiError } from "../../api/client";
import type { Fusion, FusionSprite } from "../../api/types";
import { SpriteImage } from "../../components/SpriteImage";
import { Spinner } from "../../components/ui/Spinner";
import { formatArtists } from "../../lib/format";

interface FusionStageProps {
  fusion: Fusion | undefined;
  sprite: FusionSprite | undefined;
  loading: boolean;
  error: Error | null;
  onSelectSprite: (id: string) => void;
}

export function FusionStage({ fusion, sprite, loading, error, onSelectSprite }: FusionStageProps) {
  const missing = error instanceof ApiError && error.code === "fusion_sprite_missing";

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
            <span className="mono muted">· {sprite.id}</span>
          </p>
        )}
      </div>

      {fusion && fusion.sprites.length > 1 && (
        <div className="variants" role="radiogroup" aria-label="Sprite alternativi">
          {fusion.sprites.map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={s.id === sprite?.id}
              className={clsx("variants__item", s.id === sprite?.id && "is-active")}
              onClick={() => onSelectSprite(s.id)}
              title={`${s.variant ? `Variante ${s.variant.toUpperCase()}` : "Principale"} — ${formatArtists(s.artists)}`}
            >
              <SpriteImage src={s.url} alt={`Variante ${s.variant || "principale"}`} size={44} />
              <span>{s.variant ? s.variant.toUpperCase() : "Main"}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
