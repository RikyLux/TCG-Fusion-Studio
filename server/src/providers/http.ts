import { ProviderError } from "../lib/errors.js";

/** Traduce una risposta HTTP non-OK in un ProviderError con semantica di retry. */
export async function toProviderError(provider: string, response: Response, credential?: string): Promise<ProviderError> {
  const raw = await response.text().catch(() => "");
  let detail = raw;
  let code = "";
  try {
    const body = JSON.parse(raw) as { error?: { message?: string; code?: string }; message?: string; code?: string };
    const error = body?.error ?? body;
    detail = typeof error?.message === "string" ? error.message : "";
    code = error?.code ?? "";
  } catch { /* risposta non JSON */ }
  if (credential) detail = detail.split(credential).join("[redacted]");
  const after = response.headers.get("retry-after");
  const seconds = Number(after);
  const retryAfterMs = after && !Number.isFinite(seconds) ? Date.parse(after) - Date.now() : seconds * 1000;
  const balanceExhausted = code === "insufficient_quota" || code === "INSUFFICIENT_BALANCE";
  const retryable = (response.status === 429 && !balanceExhausted) || response.status === 408 || response.status >= 500;
  const label =
    response.status === 429 ? "rate limit raggiunto" : response.status >= 500 ? "errore del servizio" : "richiesta rifiutata";
  return new ProviderError(
    `${provider}: ${label} (HTTP ${response.status})${detail ? ` — ${detail.slice(0, 300)}` : ""}`,
    retryable,
    Number.isFinite(retryAfterMs) && retryAfterMs > 0 ? retryAfterMs : undefined,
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
