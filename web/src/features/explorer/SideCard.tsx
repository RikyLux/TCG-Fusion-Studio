import clsx from "clsx";
import { Dices, Lock, LockOpen } from "lucide-react";
import { PokemonPicker } from "../../components/PokemonPicker";
import { SpriteImage } from "../../components/SpriteImage";
import { Button } from "../../components/ui/Button";
import type { Pokemon } from "../../api/types";
import { pad3 } from "../../lib/format";
import type { Side } from "./useExplorer";

interface SideCardProps {
  side: Side;
  pokemon: Pokemon | undefined;
  allPokemon: Pokemon[];
  locked: boolean;
  busy: boolean;
  onToggleLock: () => void;
  onRandomize: () => void;
  onChoose: (id: number) => void;
}

const sideCopy: Record<Side, { title: string; hint: string }> = {
  head: { title: "Testa", hint: "Determina testa e tratti del viso" },
  body: { title: "Corpo", hint: "Determina corpo e colori" },
};

export function SideCard({ side, pokemon, allPokemon, locked, busy, onToggleLock, onRandomize, onChoose }: SideCardProps) {
  const copy = sideCopy[side];
  return (
    <section className={clsx("side-card", locked && "is-locked")} aria-label={copy.title}>
      <header className="side-card__header">
        <div>
          <span className="eyebrow">{copy.title}</span>
          <p className="side-card__hint">{copy.hint}</p>
        </div>
        <Button
          variant={locked ? "primary" : "ghost"}
          size="sm"
          iconOnly
          icon={locked ? <Lock size={16} /> : <LockOpen size={16} />}
          onClick={onToggleLock}
          aria-pressed={locked}
        >
          {locked ? "Sblocca" : "Blocca"}
        </Button>
      </header>

      <div className="side-card__sprite">
        <SpriteImage src={pokemon?.spriteUrl} alt={pokemon?.name ?? "Pokémon"} size="100%" />
      </div>

      <div className="side-card__identity">
        <h3>{pokemon?.name ?? "—"}</h3>
        {pokemon && <span className="mono muted">#{pad3(pokemon.id)}</span>}
      </div>

      <div className="side-card__controls">
        <PokemonPicker pokemon={allPokemon} value={pokemon} onChange={(p) => onChoose(p.id)} label={`Seleziona ${copy.title.toLowerCase()}`} disabled={locked} />
        <Button iconOnly icon={<Dices size={16} />} onClick={onRandomize} disabled={locked || busy}>
          {`Randomizza ${copy.title.toLowerCase()}`}
        </Button>
      </div>
    </section>
  );
}
