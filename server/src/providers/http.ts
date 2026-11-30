import { ProviderError } from "../lib/errors.js";

/** Traduce una risposta HTTP non-OK in un ProviderError con semantica di retry. */
export async function toProviderError(provider: string, response: Response): Promise<ProviderError> {
  let detail = "";
  try {
    const body = (await response.json()) as { error?: { message?: string } };
    detail = body.error?.message ?? "";
  } catch {
    detail = await response.text().catch(() => "");
  }
  const retryAfter = Number(response.headers.get("retry-after"));
  const retryable = response.status === 429 || response.status === 408 || response.status >= 500;
  const label =
    response.status === 429 ? "rate limit raggiunto" : response.status >= 500 ? "errore del servizio" : "richiesta rifiutata";
  return new ProviderError(
    `${provider}: ${label} (HTTP ${response.status})${detail ? ` — ${detail.slice(0, 300)}` : ""}`,
    retryable,
    Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined,
  );
}

/** Errori di rete e timeout sono riprovabili; un abort esplicito (annullamento) no. */
export function wrapNetworkError(provider: string, error: unknown, signal: AbortSignal): never {
  if (error instanceof ProviderError) throw error;
  if (signal.aborted) {
    const reason = signal.reason instanceof Error ? signal.reason.message : String(signal.reason ?? "abort");
    throw new ProviderError(`${provider}: ${reason}`, reason.includes("timeout"));
  }
  throw new ProviderError(`${provider}: errore di rete — ${(error as Error)?.message ?? error}`, true);
}
