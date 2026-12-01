import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { api } from "../../api/client";
import { useFusion } from "../../api/hooks";
import type { Fusion, FusionSide, FusionSprite } from "../../api/types";
import { readExplorerPreferences, saveExplorerPreferences } from "./explorerStore";

export type Side = FusionSide;

const CUSTOM_ONLY_KEY = "tfs.explorer.customOnly";

function readCustomOnly() {
  try {
    return localStorage.getItem(CUSTOM_ONLY_KEY) === "true";
  } catch {
    return false;
  }
}

const toInt = (value: string | null) => {
  const id = Number(value);
  return value && /^\d+$/.test(value) && Number.isSafeInteger(id) && id > 0 ? id : undefined;
};

/**
 * L'URL rende condivisibile la selezione. Lo storage recupera l'ultima scelta entrando dalla home.
 */
export function useExplorer() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const headId = toInt(params.get("h"));
  const bodyId = toInt(params.get("b"));
  const selectedSpriteId = params.get("s");
  const [locks, setLocks] = useState(() => readExplorerPreferences().locks);
  const [customOnly, setCustomOnly] = useState(readCustomOnly);
  const [randomizing, setRandomizing] = useState(false);
  const [randomError, setRandomError] = useState<string | null>(null);
  const pendingRandom = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const fusionQuery = useFusion(headId, bodyId);
  // keepPreviousData mostra la fusione precedente durante il caricamento: la usiamo solo se corrisponde alla coppia.
  const fusion: Fusion | undefined =
    fusionQuery.data && fusionQuery.data.id === `${headId}.${bodyId}` ? fusionQuery.data : undefined;

  const sprite: FusionSprite | undefined = useMemo(
    () => fusion?.sprites.find((s) => s.id === selectedSpriteId) ?? fusion?.sprites[0],
    [fusion, selectedSpriteId],
  );

  useEffect(() => {
    const selection = headId === undefined || bodyId === undefined
      ? readExplorerPreferences().selection
      : { headId, bodyId, spriteId: selectedSpriteId };
    saveExplorerPreferences({ locks, selection });
  }, [headId, bodyId, selectedSpriteId, locks]);

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_ONLY_KEY, String(customOnly));
    } catch {
      /* ignora */
    }
  }, [customOnly]);

  const setPair = useCallback(
    (head: number, body: number, spriteId?: string | null, replace = false) => {
      setRandomError(null);
      setParams({ h: String(head), b: String(body), ...(spriteId ? { s: spriteId } : {}) }, { replace });
    },
    [setParams],
  );

  const randomize = useCallback(
    async (fixed: Partial<Record<Side, number>>) => {
      if (pendingRandom.current) return;
      pendingRandom.current = true;
      setRandomizing(true);
      setRandomError(null);
      try {
        const pair = await api.randomFusion({
          headId: fixed.head,
          bodyId: fixed.body,
          customOnly,
          exclude: headId !== undefined && bodyId !== undefined ? { headId, bodyId } : undefined,
        });
        if (mounted.current) setPair(pair.headId, pair.bodyId);
      } catch (error) {
        if (mounted.current) setRandomError((error as Error).message);
      } finally {
        pendingRandom.current = false;
        if (mounted.current) setRandomizing(false);
      }
    },
    [headId, bodyId, customOnly, setPair],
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
    (side: Side) => {
      if (locks[side]) return;
      return randomize(side === "head" ? { body: bodyId } : { head: headId });
    },
    [randomize, headId, bodyId, locks],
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

  useEffect(() => {
    if (headId !== undefined && bodyId !== undefined) return;
    const saved = readExplorerPreferences().selection;
    if (saved) {
      setPair(headId ?? saved.headId, bodyId ?? saved.bodyId, headId === undefined && bodyId === undefined ? saved.spriteId : null, true);
      return;
    }
    void randomize({ head: headId, body: bodyId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);

  return {
    headId,
    bodyId,
    fusion,
    sprite,
    locks,
    customOnly,
    setCustomOnly,
    loading: fusionQuery.isFetching && !fusion,
    error: fusionQuery.error,
    randomError,
    randomizing,
    randomizeUnlocked,
    randomizeSide,
    setPair,
    choose,
    swap,
    toggleLock,
    selectSprite,
  };
}
