/** Errore applicativo con codice HTTP, serializzato in modo uniforme dalle route. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new AppError(404, "not_found", `${what} non trovato`);
export const badRequest = (message: string, details?: unknown) =>
  new AppError(400, "bad_request", message, details);

/**
 * Errore restituito da un provider AI. `retryable` distingue rate limit, timeout
 * e 5xx (riprovabili) da errori di contenuto o configurazione (definitivi).
 */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}
