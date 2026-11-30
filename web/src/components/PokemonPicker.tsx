import clsx from "clsx";
import { ChevronDown, Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Pokemon } from "../api/types";
import { pad3 } from "../lib/format";
import { SpriteImage } from "./SpriteImage";

interface PokemonPickerProps {
  pokemon: Pokemon[];
  value: Pokemon | undefined;
  onChange: (pokemon: Pokemon) => void;
  label: string;
  disabled?: boolean;
}

const MAX_RESULTS = 80;

function matches(p: Pokemon, query: string) {
  const q = query.trim().toLowerCase().replace(/^#/, "");
  if (!q) return true;
  if (/^\d+$/.test(q)) return String(p.id).startsWith(q);
  return p.name.toLowerCase().includes(q);
}

/** Combobox con ricerca per nome o ID e navigazione da tastiera. */
export function PokemonPicker({ pokemon, value, onChange, label, disabled }: PokemonPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  const results = useMemo(() => pokemon.filter((p) => matches(p, query)).slice(0, MAX_RESULTS), [pokemon, query]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  useEffect(() => setActive(0), [query]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const select = (p: Pokemon) => {
    onChange(p);
    setOpen(false);
    setQuery("");
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setActive((i) => Math.min(results.length - 1, i + 1));
        break;
      case "ArrowUp":
        event.preventDefault();
        setActive((i) => Math.max(0, i - 1));
        break;
      case "Enter":
        event.preventDefault();
        if (results[active]) select(results[active]);
        break;
      case "Escape":
        setOpen(false);
        break;
    }
  };

  return (
    <div className="picker" ref={rootRef}>
      <button
        type="button"
        className="picker__trigger"
        onClick={() => setOpen((o) => !o)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${value?.name ?? "nessuna selezione"}`}
      >
        <Search size={15} />
        <span>Cerca per nome o ID</span>
        <ChevronDown size={15} className="picker__chevron" />
      </button>

      {open && (
        <div className="picker__popover" onKeyDown={onKeyDown}>
          <div className="picker__search">
            <Search size={15} />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="es. Embrix oppure 12"
              role="combobox"
              aria-controls={listId}
              aria-expanded
              aria-activedescendant={results[active] ? `${listId}-${results[active].id}` : undefined}
            />
          </div>
          <ul className="picker__list" role="listbox" id={listId} ref={listRef} aria-label={label}>
            {results.length === 0 && <li className="picker__empty">Nessun risultato per “{query}”</li>}
            {results.map((p, index) => (
              <li
                key={p.id}
                id={`${listId}-${p.id}`}
                data-index={index}
                role="option"
                aria-selected={p.id === value?.id}
                className={clsx("picker__option", index === active && "is-active", p.id === value?.id && "is-selected")}
                onMouseEnter={() => setActive(index)}
                onClick={() => select(p)}
              >
                <SpriteImage src={p.spriteUrl} alt={p.name} size={36} />
                <span className="picker__name">{p.name}</span>
                <span className="picker__id">#{pad3(p.id)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
