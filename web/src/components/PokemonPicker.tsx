import clsx from "clsx";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useFusionPartners } from "../api/hooks";
import type { FusionAvailability, FusionSide, Pokemon } from "../api/types";
import { pad3 } from "../lib/format";
import { SpriteImage } from "./SpriteImage";
import { Button } from "./ui/Button";
import { Modal } from "./ui/Modal";

interface PokemonPickerProps {
  pokemon: Pokemon[];
  value: Pokemon | undefined;
  partner: Pokemon | undefined;
  side: FusionSide;
  onChange: (pokemon: Pokemon) => void;
  disabled?: boolean;
}

type AvailabilityFilter = "any" | FusionAvailability;
type Sort = "id" | "name" | "custom";
interface Filters {
  query: string;
  types: string[];
  availability: AvailabilityFilter;
  minCustom: number;
  sort: Sort;
}

const INITIAL_FILTERS: Filters = { query: "", types: [], availability: "any", minCustom: 0, sort: "id" };
const compactViewport = window.matchMedia("(min-width: 761px) and (max-height: 570px)");
function watchCompactViewport(callback: () => void) {
  compactViewport.addEventListener("change", callback);
  return () => compactViewport.removeEventListener("change", callback);
}
const TYPE_NAMES: Record<string, string> = {
  normal: "Normale", fire: "Fuoco", water: "Acqua", electric: "Elettro", grass: "Erba", ice: "Ghiaccio",
  fighting: "Lotta", poison: "Veleno", ground: "Terra", flying: "Volante", psychic: "Psico", bug: "Coleottero",
  rock: "Roccia", ghost: "Spettro", dragon: "Drago", dark: "Buio", steel: "Acciaio", fairy: "Folletto", stellar: "Astrale",
};
const AVAILABILITY: Record<FusionAvailability, string> = {
  custom: "Sprite custom", automatic: "Solo automatico", missing: "Sprite assente",
};
const typeName = (type: string) => TYPE_NAMES[type] ?? type;
const normalize = (value: string) => value.toLocaleLowerCase("it").normalize("NFD").replace(/\p{Diacritic}/gu, "");

function matches(pokemon: Pokemon, query: string) {
  const name = normalize(pokemon.name);
  return normalize(query).trim().split(/\s+/).every((term) => {
    const id = term.replace(/^#/, "");
    if (/^\d+$/.test(id)) return String(pokemon.id).startsWith(id) || pad3(pokemon.id).startsWith(id);
    return name.includes(term);
  });
}

export function PokemonPicker({ pokemon, value, partner, side, onChange, disabled }: PokemonPickerProps) {
  const [open, setOpen] = useState(false);
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [page, setPage] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const firstResultRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const { data: compatibility, isFetching, isError } = useFusionPartners(side, partner?.id, open);
  const title = side === "head" ? "Cerca Pokémon per la testa" : "Cerca Pokémon per il corpo";
  const pageSize = useSyncExternalStore(watchCompactViewport, () => compactViewport.matches) ? 8 : 12;

  const types = useMemo(() => [...new Set(pokemon.flatMap((entry) => entry.types ?? []))]
    .sort((a, b) => typeName(a).localeCompare(typeName(b), "it")), [pokemon]);
  const hasCoverage = pokemon.some((entry) => entry.customFusions !== undefined);
  const results = useMemo(() => {
    const visible = pokemon.filter((entry) =>
      matches(entry, filters.query) &&
      filters.types.every((type) => entry.types?.includes(type)) &&
      (filters.minCustom === 0 || (entry.customFusions?.[side] ?? 0) >= filters.minCustom) &&
      (filters.availability === "any" || compatibility?.partners[entry.id] === filters.availability),
    );
    if (filters.sort === "name") return visible.sort((a, b) => a.name.localeCompare(b.name, "it") || a.id - b.id);
    if (filters.sort === "custom") {
      return visible.sort((a, b) => (b.customFusions?.[side] ?? -1) - (a.customFusions?.[side] ?? -1) || a.id - b.id);
    }
    return visible;
  }, [pokemon, side, filters, compatibility]);

  const pageCount = Math.max(1, Math.ceil(results.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const displayed = results.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const update = (patch: Partial<Filters>) => {
    setPage(0);
    setFilters((current) => ({ ...current, ...patch }));
  };
  const select = (entry: Pokemon) => {
    onChange(entry);
    close();
  };
  const showPicker = () => {
    setFilters(INITIAL_FILTERS);
    setPage(0);
    setOpen(true);
  };

  return (
    <div className="picker">
      <Button className="picker__trigger" icon={<Search size={16} />} onClick={showPicker} disabled={disabled}
        aria-haspopup="dialog" aria-expanded={open} aria-label={title}>
        Cerca
      </Button>

      <Modal open={open} onClose={close} title={title} size="full" className="picker-modal" initialFocus={inputRef}>
        <div className="picker__layout">
          <aside className="picker__filters" aria-label="Filtri Pokémon">
            <div className="picker__filter-heading">
              <h3>Filtri</h3>
              <Button variant="ghost" size="sm" onClick={() => update(INITIAL_FILTERS)}>Azzera</Button>
            </div>
            {partner && (
              <label className="picker__field">
                <span>Con {partner.name}</span>
                <select value={filters.availability} onChange={(event) => update({ availability: event.target.value as AvailabilityFilter })}>
                  <option value="any">Tutte le combinazioni</option>
                  {Object.entries(AVAILABILITY).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
                {isFetching && <small role="status">Verifica combinazioni…</small>}
                {compatibility && !compatibility.complete && <small>Disponibilità limitata alle coppie in cache</small>}
                {isError && <small>Disponibilità temporaneamente irraggiungibile</small>}
              </label>
            )}
            {hasCoverage && (
              <label className="picker__field">
                <span>Numero di fusioni custom</span>
                <select value={filters.minCustom} onChange={(event) => update({ minCustom: Number(event.target.value) })}>
                  <option value={0}>Qualsiasi</option>
                  {[1, 100, 300, 500].map((count) => <option key={count} value={count}>Almeno {count}</option>)}
                </select>
              </label>
            )}
            {types.length > 0 && (
              <fieldset className="picker__type-filter">
                <legend>Tipi Pokémon</legend>
                <small>Abbina tutti i tipi selezionati</small>
                <div>
                  {types.map((type) => {
                    const selected = filters.types.includes(type);
                    return (
                      <button key={type} type="button" className="picker__type" data-type={type} aria-pressed={selected}
                        onClick={() => update({ types: selected ? filters.types.filter((value) => value !== type) : [...filters.types, type] })}>
                        {typeName(type)}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            )}
          </aside>

          <section className="picker__results" aria-label="Risultati Pokémon">
            <div className="picker__toolbar">
              <label className="picker__search">
                <Search size={18} />
                <input ref={inputRef} type="search" value={filters.query} onChange={(event) => update({ query: event.target.value })}
                  placeholder="Nome o numero Pokédex" aria-label="Nome o numero Pokédex"
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && displayed[0]) select(displayed[0]);
                    if (event.key === "ArrowDown" && displayed.length) {
                      event.preventDefault();
                      firstResultRef.current?.focus();
                    }
                  }} />
              </label>
              <label className="picker__sort">
                <span>Ordina per</span>
                <select value={filters.sort} onChange={(event) => update({ sort: event.target.value as Sort })}>
                  <option value="id">Numero Pokédex</option>
                  <option value="name">Nome</option>
                  {hasCoverage && <option value="custom">Più fusioni custom</option>}
                </select>
              </label>
            </div>

            {displayed.length === 0 ? (
              <p className="picker__empty">{isFetching && filters.availability !== "any"
                ? "Caricamento delle combinazioni…" : "Nessun Pokémon corrisponde ai filtri."}</p>
            ) : (
              <ul className="picker__grid">
                {displayed.map((entry, index) => {
                  const state = compatibility?.partners[entry.id];
                  const selected = value?.id === entry.id;
                  return (
                    <li key={entry.id}>
                      <button ref={index === 0 ? firstResultRef : undefined} type="button" className={clsx("picker__option", selected && "is-selected")}
                        aria-pressed={selected} onClick={() => select(entry)}>
                        <SpriteImage className="picker__sprite" src={entry.spriteUrl} alt="" />
                        <span className="picker__identity">
                          <span className="picker__id">#{pad3(entry.id)}</span>
                          <strong>{entry.name}</strong>
                          <span className="picker__types">
                            {entry.types?.map((type) => <span className="picker__type" data-type={type} key={type}>{typeName(type)}</span>)}
                          </span>
                          {state && <small className="picker__availability" data-availability={state}>{AVAILABILITY[state]}</small>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="picker__pagination">
              <span role="status">{results.length} {results.length === 1 ? "Pokémon trovato" : "Pokémon trovati"}</span>
              {pageCount > 1 && <div>
                <Button size="sm" iconOnly icon={<ChevronLeft size={17} />} disabled={currentPage === 0}
                  onClick={() => setPage(currentPage - 1)}>Pagina precedente</Button>
                <span className="mono">{currentPage + 1} / {pageCount}</span>
                <Button size="sm" iconOnly icon={<ChevronRight size={17} />} disabled={currentPage + 1 >= pageCount}
                  onClick={() => setPage(currentPage + 1)}>Pagina successiva</Button>
              </div>}
            </div>
          </section>
        </div>
      </Modal>
    </div>
  );
}
