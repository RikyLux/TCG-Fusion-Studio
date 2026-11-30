import { ArrowLeftRight, Check, Dices, X } from "lucide-react";
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { usePokemon } from "../../api/hooks";
import { Button } from "../../components/ui/Button";
import { FusionStage } from "./FusionStage";
import { SideCard } from "./SideCard";
import { useExplorer } from "./useExplorer";

export function ExplorerPage() {
  const navigate = useNavigate();
  const { data: pokemon = [] } = usePokemon();
  const explorer = useExplorer();
  const { fusion, sprite, locks, randomizing } = explorer;

  const head = pokemon.find((p) => p.id === explorer.headId);
  const body = pokemon.find((p) => p.id === explorer.bodyId);
  const bothLocked = locks.head && locks.body;
  const canAccept = !!sprite && !!fusion && !explorer.loading;

  // Accept conserva l'esatto riferimento selezionato: l'ID dello sprite (variante inclusa).
  const accept = () => sprite && navigate(`/studio/${encodeURIComponent(sprite.id)}`);
  // Reject scarta la proposta senza alcuna richiesta AI.
  const reject = () => void explorer.randomizeUnlocked();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest("input, textarea, [role=dialog]") || event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === "a" && canAccept) accept();
      else if (key === "x" && !bothLocked) reject();
      else if (key === "r" && !bothLocked) void explorer.randomizeUnlocked();
      else if (key === "s") explorer.swap();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="page explorer">
      <header className="page__header">
        <div>
          <span className="eyebrow">Fusion Explorer</span>
          <h1>Trova la prossima illustrazione</h1>
        </div>
        <p className="page__lede">Blocca un lato, randomizza l'altro, scambia l'ordine. Accetta solo ciò che vale una carta.</p>
      </header>

      <div className="explorer__grid">
        <SideCard
          side="head"
          pokemon={head}
          allPokemon={pokemon}
          locked={locks.head}
          busy={randomizing}
          onToggleLock={() => explorer.toggleLock("head")}
          onRandomize={() => void explorer.randomizeSide("head")}
          onChoose={(id) => explorer.choose("head", id)}
        />

        <div className="explorer__center">
          <FusionStage fusion={fusion} sprite={sprite} loading={explorer.loading} error={explorer.error} onSelectSprite={explorer.selectSprite} />
          <Button className="explorer__swap" variant="ghost" icon={<ArrowLeftRight size={16} />} onClick={explorer.swap}>
            Inverti testa e corpo
          </Button>
        </div>

        <SideCard
          side="body"
          pokemon={body}
          allPokemon={pokemon}
          locked={locks.body}
          busy={randomizing}
          onToggleLock={() => explorer.toggleLock("body")}
          onRandomize={() => void explorer.randomizeSide("body")}
          onChoose={(id) => explorer.choose("body", id)}
        />
      </div>

      <div className="decision-bar">
        <Button variant="danger" size="lg" icon={<X size={20} />} onClick={reject} disabled={bothLocked || randomizing}>
          Reject
        </Button>
        <Button
          variant="ghost"
          size="lg"
          icon={<Dices size={20} />}
          onClick={() => void explorer.randomizeUnlocked()}
          loading={randomizing}
          disabled={bothLocked}
          title={bothLocked ? "Sblocca almeno un lato per randomizzare" : undefined}
        >
          Randomizza
        </Button>
        <Button variant="success" size="lg" icon={<Check size={20} />} onClick={accept} disabled={!canAccept}>
          Accept
        </Button>
      </div>
      <p className="shortcuts muted">
        Scorciatoie: <kbd>A</kbd> accetta · <kbd>X</kbd> rifiuta · <kbd>R</kbd> randomizza · <kbd>S</kbd> inverti
      </p>
    </div>
  );
}
