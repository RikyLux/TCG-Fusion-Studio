import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { api } from "../../api/client";
import { useFusion } from "../../api/hooks";
import type { Fusion, FusionSprite } from "../../api/types";

export type Side = "head" | "body";
type Locks = Record<Side, boolean>;

const LOCKS_KEY = "tfs.explorer.locks";

function readLocks(): Locks {
  try {
    const stored = JSON.parse(localStorage.getItem(LOCKS_KEY) ?? "null") as Locks | null;
    if (stored && typeof stored.head === "boolean" && typeof stored.body === "boolean") return stored;
  } catch {
    /* storage non disponibile */
  }
  return { head: false, body: false };
}

const toInt = (value: string | null) => (value !== null && /^\d+$/.test(value) ? Number(value) : undefined);

/**
 * Stato dell'Explorer. La coppia corrente vive nell'URL (?h=&b=&s=) così sopravvive
 * al refresh ed è condivisibile; i lucchetti sono preferenze locali.
 */
export function useExplorer() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const headId = toInt(params.get("h"));
  const bodyId = toInt(params.get("b"));
  const selectedSpriteId = params.get("s");
  const [locks, setLocks] = useState<Locks>(readLocks);
  const [randomizing, setRandomizing] = useState(false);
  const [randomError, setRandomError] = useState<string | null>(null);

  const fusionQuery = useFusion(headId, bodyId);
  // keepPreviousData mostra la fusione precedente durante il caricamento: la usiamo solo se corrisponde alla coppia.
  const fusion: Fusion | undefined =
    fusionQuery.data && fusionQuery.data.id === `${headId}.${bodyId}` ? fusionQuery.data : undefined;

  const sprite: FusionSprite | undefined = useMemo(
    () => fusion?.sprites.find((s) => s.id === selectedSpriteId) ?? fusion?.sprites[0],
    [fusion, selectedSpriteId],
  );

  useEffect(() => {
    try {
      localStorage.setItem(LOCKS_KEY, JSON.stringify(locks));
    } catch {
      /* ignora */
    }
  }, [locks]);

  const setPair = useCallback(
    (head: number, body: number) => setParams({ h: String(head), b: String(body) }, { replace: false }),
    [setParams],
  );

  const randomize = useCallback(
    async (fixed: Partial<Record<Side, number>>) => {
      setRandomizing(true);
      setRandomError(null);
      try {
        const pair = await api.randomFusion({
          headId: fixed.head,
          bodyId: fixed.body,
          exclude: headId !== undefined && bodyId !== undefined ? { headId, bodyId } : undefined,
        });
        setPair(pair.headId, pair.bodyId);
      } catch (error) {
        setRandomError((error as Error).message);
      } finally {
        setRandomizing(false);
      }
    },
    [headId, bodyId, setPair],
  );

  /** Randomizza tutto ciò che non è bloccato. */
  const randomizeUnlocked = useCallback(
    () =>
      randomize({
        head: locks.head ? headId : undefined,
        body: locks.body ? bodyId : undefined,
      }),
    [randomize, locks, headId, bodyId],
  );

  /** Randomizza un solo lato mantenendo fisso l'altro. */
  const randomizeSide = useCallback(
    (side: Side) => randomize(side === "head" ? { body: bodyId } : { head: headId }),
    [randomize, headId, bodyId],
  );

  const choose = useCallback(
    (side: Side, id: number) => {
      if (side === "head") setPair(id, bodyId ?? id);
      else setPair(headId ?? id, id);
    },
    [setPair, headId, bodyId],
  );

  /** Inverte l'ordine: i lucchetti seguono il Pokémon a cui sono applicati. */
  const swap = useCallback(() => {
    if (headId === undefined || bodyId === undefined) return;
    setPair(bodyId, headId);
    setLocks((l) => ({ head: l.body, body: l.head }));
  }, [headId, bodyId, setPair]);

  const toggleLock = useCallback((side: Side) => setLocks((l) => ({ ...l, [side]: !l[side] })), []);

  const selectSprite = useCallback(
    (spriteId: string) => {
      const next = new URLSearchParams(params);
      next.set("s", spriteId);
      setParams(next, { replace: true });
    },
    [params, setParams],
  );

  // Senza coppia nell'URL l'app propone due Pokémon. Tornando dallo studio
  // (state.continueFrom) i lati bloccati mantengono il Pokémon appena usato.
  useEffect(() => {
    if (headId !== undefined && bodyId !== undefined) return;
    const from = (location.state as { continueFrom?: { headId: number; bodyId: number } } | null)?.continueFrom;
    void randomize({
      head: from && locks.head ? from.headId : undefined,
      body: from && locks.body ? from.bodyId : undefined,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);

  return {
    headId,
    bodyId,
    fusion,
    sprite,
    locks,
    loading: fusionQuery.isFetching && !fusion,
    error: fusionQuery.error ?? (randomError ? new Error(randomError) : null),
    randomizing,
    randomizeUnlocked,
    randomizeSide,
    choose,
    swap,
    toggleLock,
    selectSprite,
  };
}
