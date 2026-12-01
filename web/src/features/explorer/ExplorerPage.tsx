import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, Check, Dices, Grid2X2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { queryKeys, usePokemon } from "../../api/hooks";
import { Button } from "../../components/ui/Button";
import { FusionStage } from "./FusionStage";
import { RandomFusionDialog } from "./RandomFusionDialog";
import { SideCard } from "./SideCard";
import { useExplorer } from "./useExplorer";

export function ExplorerPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [showBatch, setShowBatch] = useState(false);
  const closeBatch = useCallback(() => setShowBatch(false), []);
  const { data: pokemon = [] } = usePokemon();
  const explorer = useExplorer();
  const { fusion, sprite, locks, randomizing } = explorer;

  const head = pokemon.find((p) => p.id === explorer.headId);
  const body = pokemon.find((p) => p.id === explorer.bodyId);
  const bothLocked = locks.head && locks.body;
  const canAccept = !!sprite && !!fusion && !explorer.loading && !randomizing;
  const canSwap = head !== undefined && body !== undefined && !randomizing;

  // Accept conserva l'esatto riferimento selezionato: l'ID dello sprite (variante inclusa).
  const accept = () => sprite && navigate(`/studio/${encodeURIComponent(sprite.id)}`);
  // Reject scarta la proposta senza alcuna richiesta AI.
  const reject = () => void explorer.randomizeUnlocked();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (showBatch || target.closest("input, textarea, select, [role=dialog]") || event.metaKey || event.ctrlKey || event.altKey || event.repeat || randomizing) return;
      const key = event.key.toLowerCase();
      if (key === "a" && canAccept) accept();
      else if (key === "x" && !bothLocked) reject();
      else if (key === "r" && !bothLocked) void explorer.randomizeUnlocked();
      else if (key === "s" && canSwap) explorer.swap();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="page explorer">
      <header className="explorer__header">
        <h1>Fusion Explorer</h1>
        <p className="shortcuts muted">
          <span><kbd>A</kbd> Accetta</span><span><kbd>X</kbd> Scarta</span><span><kbd>R</kbd> Randomizza</span><span><kbd>S</kbd> Inverti</span>
        </p>
      </header>

      <div className="explorer__grid">
        <SideCard
          side="head"
          pokemon={head}
          partner={body}
          allPokemon={pokemon}
          locked={locks.head}
          busy={randomizing}
          onToggleLock={() => explorer.toggleLock("head")}
          onRandomize={() => void explorer.randomizeSide("head")}
          onChoose={(id) => explorer.choose("head", id)}
        />

        <FusionStage fusion={fusion} sprite={sprite} loading={explorer.loading || (!fusion && randomizing)}
          error={explorer.error} onSelectSprite={explorer.selectSprite} />

        <SideCard
          side="body"
          pokemon={body}
          partner={head}
          allPokemon={pokemon}
          locked={locks.body}
          busy={randomizing}
          onToggleLock={() => explorer.toggleLock("body")}
          onRandomize={() => void explorer.randomizeSide("body")}
          onChoose={(id) => explorer.choose("body", id)}
        />
      </div>

      <footer className="explorer__footer">
        <div className="explorer__preferences">
          <label className="explorer__custom">
            <input type="checkbox" checked={explorer.customOnly} disabled={randomizing}
              onChange={(event) => explorer.setCustomOnly(event.target.checked)} />
            <span>Solo fusioni con sprite custom</span>
          </label>
          {explorer.randomError && <p className="explorer__error" role="alert">{explorer.randomError}</p>}
        </div>
        <div className="decision-bar">
          <Button variant="danger" icon={<X size={18} />} onClick={reject} disabled={bothLocked || randomizing}>
            Scarta
          </Button>
          <Button variant="secondary" icon={<Dices size={18} />} onClick={() => void explorer.randomizeUnlocked()}
            loading={randomizing} disabled={bothLocked} title={bothLocked ? "Sblocca almeno un lato per randomizzare" : undefined}>
            Randomizza
          </Button>
          <Button icon={<Grid2X2 size={17} />} onClick={() => setShowBatch(true)} disabled={bothLocked || randomizing}
            aria-haspopup="dialog" aria-expanded={showBatch}>
            Random 10
          </Button>
          <Button variant="success" icon={<Check size={18} />} onClick={accept} disabled={!canAccept}>
            Accetta
          </Button>
        </div>
        <Button className="explorer__swap" variant="ghost" icon={<ArrowLeftRight size={16} />} onClick={explorer.swap} disabled={!canSwap}>
          Inverti testa e corpo
        </Button>
      </footer>
      {showBatch && <RandomFusionDialog
        filters={{
          headId: locks.head ? explorer.headId : undefined,
          bodyId: locks.body ? explorer.bodyId : undefined,
          customOnly: explorer.customOnly,
          exclude: explorer.headId !== undefined && explorer.bodyId !== undefined ? { headId: explorer.headId, bodyId: explorer.bodyId } : undefined,
        }}
        onClose={closeBatch}
        onSelect={(next, reference) => {
          queryClient.setQueryData(queryKeys.fusion(reference.headId, reference.bodyId), next);
          explorer.setPair(reference.headId, reference.bodyId, reference.id);
          closeBatch();
        }}
      />}
    </div>
  );
}
