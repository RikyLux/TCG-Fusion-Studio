import { useEffect, useState } from "react";
import { api } from "../../api/client";
import type { IdeaInput, PromptConflict, PromptPreview } from "../../api/types";

interface PreviewState {
  prompts: PromptPreview[];
  conflicts: PromptConflict[];
  loading: boolean;
}

/** Anteprima del prompt finale calcolata dal backend (stessa logica usata per i job), con debounce. */
export function usePromptPreview(input: IdeaInput, delay = 350): PreviewState {
  const [state, setState] = useState<PreviewState>({ prompts: [], conflicts: [], loading: true });
  const serialized = JSON.stringify(input);

  useEffect(() => {
    let cancelled = false;
    setState((s) => ({ ...s, loading: true }));
    const timer = setTimeout(() => {
      api
        .previewPrompts(JSON.parse(serialized) as IdeaInput)
        .then((result) => !cancelled && setState({ prompts: result.prompts, conflicts: result.conflicts, loading: false }))
        .catch(() => !cancelled && setState((s) => ({ ...s, loading: false })));
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [serialized, delay]);

  return state;
}
