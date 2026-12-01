import { useQuery } from "@tanstack/react-query";
import { Dices } from "lucide-react";
import { api } from "../../api/client";
import type { Fusion, FusionSprite } from "../../api/types";
import { SpriteImage } from "../../components/SpriteImage";
import { Button } from "../../components/ui/Button";
import { Modal } from "../../components/ui/Modal";
import { Spinner } from "../../components/ui/Spinner";
import { formatSpriteId } from "../../lib/format";

type Filters = Parameters<typeof api.randomFusionBatch>[0];

export function RandomFusionDialog({ filters, onClose, onSelect }: {
  filters: Filters;
  onClose: () => void;
  onSelect: (fusion: Fusion, sprite: FusionSprite) => void;
}) {
  const { data = [], error, isFetching, refetch } = useQuery({
    queryKey: ["random-fusion-batch", filters],
    queryFn: ({ signal }) => api.randomFusionBatch(filters, signal),
    gcTime: 0,
    retry: false,
  });
  return (
    <Modal open onClose={onClose} size="full" className="random-fusions-modal" title="10 fusioni casuali" footer={
      <Button icon={<Dices size={16} />} loading={isFetching} onClick={() => void refetch()}>Estrai di nuovo</Button>
    }>
      {isFetching && <div className="random-fusions__status" role="status"><Spinner size={20} /> Cerco le fusioni…</div>}
      {error && <p className="callout callout--danger">{error.message}</p>}
      {!isFetching && !error && data.length < 10 && (
        <p className="muted" role="status">{data.length ? `${data.length} fusioni disponibili con questi filtri.` : "Nessuna fusione disponibile con questi filtri."}</p>
      )}
      <ul className="random-fusions">
        {data.map((fusion) => {
          const sprite = filters.customOnly ? fusion.sprites.find(({ variant }) => variant !== "-auto") : fusion.sprites[0];
          if (!sprite) return null;
          return (
            <li key={fusion.id}>
              <button type="button" className="random-fusions__item" disabled={isFetching} onClick={() => onSelect(fusion, sprite)}>
                <SpriteImage src={sprite.url} alt="" className="random-fusions__sprite" />
                <strong>{fusion.name}</strong>
                <span className="muted small">{fusion.head.name} + {fusion.body.name}</span>
                <span className="mono muted small">{formatSpriteId(sprite.id)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
