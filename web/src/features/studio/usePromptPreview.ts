import { useEffect, useState } from "react";
import { api } from "../../api/client";
import type { IdeaInput, PromptConflict, PromptPreview } from "../../api/types";

interface PreviewState {
  prompts: PromptPreview[];
  conflicts: PromptConflict[];
  loading: boolean;
  error?: string;
}

/** Anteprima del prompt finale calcolata dal backend (stessa logica usata per i job), con debounce. */
export function usePromptPreview(input: IdeaInput, delay = 350): PreviewState {
  const [state, setState] = useState<PreviewState>({ prompts: [], conflicts: [], loading: true });
  const serialized = JSON.stringify(input);

  useEffect(() => {
    let cancelled = false;
    const request = JSON.parse(serialized) as IdeaInput;
    if (Array.isArray(request.providers) && !request.providers.length) {
      setState({ prompts: [], conflicts: [], loading: false });
      return;
    }
    setState((s) => ({ ...s, loading: true, error: undefined }));
    const timer = setTimeout(() => {
      api
        .previewPrompts(request)
        .then((result) => !cancelled && setState({ prompts: result.prompts, conflicts: result.conflicts, loading: false }))
        .catch((error: Error) => !cancelled && setState({ prompts: [], conflicts: [], loading: false, error: error.message }));
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [serialized, delay]);

  return state;
}
