import type { FusionSide } from "../../api/types";

export type Locks = Record<FusionSide, boolean>;

interface Selection {
  headId: number;
  bodyId: number;
  spriteId: string | null;
}

interface ExplorerPreferences {
  selection?: Selection;
  locks: Locks;
}

const KEY = "tfs.explorer.preferences";
const LEGACY_LOCKS = "tfs.explorer.locks";

const validId = (id: unknown): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0;
const validLocks = (locks: Partial<Locks> | null | undefined): locks is Locks =>
  typeof locks?.head === "boolean" && typeof locks.body === "boolean";

export function readExplorerPreferences(): ExplorerPreferences {
  let locks = { head: false, body: false };
  try {
    const legacy = JSON.parse(localStorage.getItem(LEGACY_LOCKS) ?? "null") as Locks | null;
    if (validLocks(legacy)) locks = legacy;
  } catch {
    // Il browser può bloccare lo storage.
  }
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<ExplorerPreferences> | null;
    const selection = stored?.selection;
    if (validLocks(stored?.locks)) locks = stored.locks;
    if (validId(selection?.headId) && validId(selection?.bodyId)) {
      return { locks, selection: { ...selection, spriteId: typeof selection.spriteId === "string" ? selection.spriteId : null } };
    }
  } catch {
    // Una preferenza illeggibile viene sostituita al prossimo salvataggio.
  }
  return { locks };
}

export function saveExplorerPreferences(value: ExplorerPreferences) {
  try {
    localStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    // La selezione resta disponibile nell'URL durante la sessione.
  }
}
