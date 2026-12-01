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
  partner: Pokemon | undefined;
  allPokemon: Pokemon[];
  locked: boolean;
  busy: boolean;
  onToggleLock: () => void;
  onRandomize: () => void;
  onChoose: (id: number) => void;
}

export function SideCard({ side, pokemon, partner, allPokemon, locked, busy, onToggleLock, onRandomize, onChoose }: SideCardProps) {
  const title = side === "head" ? "Testa" : "Corpo";
  return (
    <section className={clsx("side-card", locked && "is-locked")} aria-label={title}>
      <header className="side-card__header">
        <h2>{title}</h2>
        <Button
          variant={locked ? "primary" : "ghost"}
          size="sm"
          iconOnly
          icon={locked ? <Lock size={16} /> : <LockOpen size={16} />}
          onClick={onToggleLock}
          aria-pressed={locked}
          disabled={busy}
        >
          {`${locked ? "Sblocca" : "Blocca"} ${title.toLowerCase()}`}
        </Button>
      </header>

      <div className="side-card__sprite">
        <SpriteImage src={pokemon?.spriteUrl} alt={pokemon?.name ?? "Pokémon"} />
      </div>

      <div className="side-card__identity">
        <h3>{pokemon?.name ?? "—"}</h3>
        {pokemon && <span className="mono muted">#{pad3(pokemon.id)}</span>}
      </div>

      <div className="side-card__controls">
        <PokemonPicker pokemon={allPokemon} value={pokemon} partner={partner} side={side} onChange={(p) => onChoose(p.id)} disabled={locked || busy} />
        <Button iconOnly icon={<Dices size={16} />} onClick={onRandomize} disabled={locked || busy}>
          {`Randomizza ${title.toLowerCase()}`}
        </Button>
      </div>
    </section>
  );
}
