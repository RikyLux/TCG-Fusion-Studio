import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../../api/client";
import type { ProviderBilling, StudioAnalytics } from "../../api/types";
import { Button } from "../../components/ui/Button";
import { Spinner } from "../../components/ui/Spinner";
import { formatSpriteId, providerLabel } from "../../lib/format";

type Usage = StudioAnalytics["usage"][number];
const operationLabel: Record<Usage["operation"], string> = {
  generate: "Generazione", edit: "Modifica", regenerate: "Rigenerazione", analysis: "Analisi sprite", training: "Training LoRA",
};
const numbers = new Intl.NumberFormat("it-IT");
const dollars = new Intl.NumberFormat("it-IT", { style: "currency", currency: "USD", maximumFractionDigits: 6 });
const dates = new Intl.DateTimeFormat("it-IT", { dateStyle: "medium" });
const cost = (value: number | null) => value === null ? "—" : dollars.format(value);
const analyticsKey = ["analytics"] as const;
const billingLinks = { google: "https://console.cloud.google.com/billing", openai: "https://platform.openai.com/usage" };
const utcDates = new Intl.DateTimeFormat("it-IT", { dateStyle: "medium", timeZone: "UTC" });

function sumUsage(rows: Usage[], key: "credits" | "actualUsd" | "estimatedUsd") {
  const amounts = rows.flatMap((row) => row[key] === null ? [] : [row[key]]);
  return amounts.length ? amounts.reduce((sum, amount) => sum + amount, 0) : null;
}

function BillingCard({ provider, configured, report }: ProviderBilling) {
  const client = useQueryClient();
  const sync = useMutation({
    mutationFn: () => api.syncProviderBilling(provider),
    onSuccess: () => client.invalidateQueries({ queryKey: analyticsKey }),
  });
  return (
    <article className="analytics__bill">
      <h3>{providerLabel[provider]}</h3>
      {report ? (
        <p><strong>{report.totalUsd === null ? "Addebiti in attesa di rendicontazione" : cost(report.totalUsd)}</strong>
          <small className="muted"> · dal {utcDates.format(new Date(report.from))} (UTC)</small>
        </p>
      ) : <p className="muted small">{configured ? "Pronto per la sincronizzazione" : "Collega la fatturazione in .env per vedere il totale del progetto."}</p>}
      <div className="analytics__bill-actions">
        {configured && <Button size="sm" icon={<RefreshCw size={14} />} loading={sync.isPending} onClick={() => sync.mutate()}>Aggiorna addebiti</Button>}
        <a href={billingLinks[provider]} target="_blank" rel="noreferrer" className="small">Apri fatturazione</a>
      </div>
      {report && <p className="muted small">Aggiornato il {dates.format(new Date(report.syncedAt))}</p>}
      {sync.error && <p className="callout callout--danger small">{sync.error.message}</p>}
    </article>
  );
}

export function AnalyticsPage() {
  const { data, isLoading, error } = useQuery({ queryKey: analyticsKey, queryFn: api.analytics, refetchInterval: 5000 });
  return (
    <div className="page analytics">
      <header className="page__header"><h1>Analytics</h1></header>
      {isLoading && <div className="page--center"><Spinner size={28} /></div>}
      {error && <p className="callout callout--danger">{error.message}</p>}
      {data && (
        <>
          <section aria-labelledby="analytics-cards">
            <h2 id="analytics-cards">Carte e illustrazioni</h2>
            <dl className="analytics__metrics">
              <div><dt>Illustrazioni</dt><dd>{numbers.format(data.illustrations)}</dd><small>{data.originals} originali su {data.sprites} sprite</small></div>
              <div><dt>Artwork approvati</dt><dd>{numbers.format(data.reviews.approved)}</dd><small>{data.reviews.pending} da revisionare · {data.reviews.rejected} scartati</small></div>
              <div><dt>Carte esportate</dt><dd>{numbers.format(data.exportedCards)}</dd><small>{data.exports} archivi generati dal nuovo tracciamento</small></div>
              <div><dt>Sprite di fusione nel catalogo</dt><dd>{numbers.format(data.catalogSprites)}</dd><small>{numbers.format(data.pokemonSprites)} sprite Pokémon base</small></div>
            </dl>
          </section>
          <section aria-labelledby="analytics-costs">
            <h2 id="analytics-costs">Costi API</h2>
            <dl className="analytics__metrics">
              <div><dt>Confermato per richiesta (USD)</dt><dd>{cost(sumUsage(data.usage, "actualUsd"))}</dd></div>
              <div><dt>Stimato dai consumi (USD)</dt><dd>{cost(sumUsage(data.usage, "estimatedUsd"))}</dd></div>
              <div><dt>Crediti PixAI</dt><dd>{sumUsage(data.usage, "credits")?.toLocaleString("it-IT") ?? "—"}</dd></div>
            </dl>
            {data.usage.length > 0 ? (
              <>
                <div className="analytics__table" role="region" aria-label="Costi per provider e attività" tabIndex={0}>
                  <table>
                    <thead><tr><th>Provider</th><th>Attività</th><th>Richieste</th><th>Effettivo (USD)</th><th>Stimato (USD)</th><th>Crediti PixAI</th><th>Costo ignoto</th></tr></thead>
                    <tbody>{data.usage.map((row) => (
                      <tr key={`${row.provider}:${row.operation}`}>
                        <th scope="row">{providerLabel[row.provider]}</th><td>{operationLabel[row.operation]}</td>
                        <td>{numbers.format(row.calls)}</td><td>{cost(row.actualUsd)}</td><td>{cost(row.estimatedUsd)}</td>
                        <td>{row.credits === null ? "—" : numbers.format(row.credits)}</td><td>{numbers.format(row.unknown)}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
                <p className="muted small">Per Google e OpenAI le stime usano i token restituiti e le tariffe pubbliche quando disponibili, anche per lo storico. Lo scontrino del provider può includere crediti e sconti.</p>
              </>
            ) : <p className="muted small">Nessuna richiesta API registrata.</p>}
          </section>
          <section aria-labelledby="analytics-billing">
            <h2 id="analytics-billing">Addebiti confermati dai provider</h2>
            <p className="muted small">Totali dei progetti collegati a partire dalla prima attività registrata dallo Studio.</p>
            <div className="analytics__billing">{data.billing.map((entry) => <BillingCard key={entry.provider} {...entry} />)}</div>
          </section>
          {data.recentSprites.length > 0 && (
            <section aria-labelledby="analytics-sprites">
              <h2 id="analytics-sprites">Sprite generati di recente</h2>
              <div className="analytics__table" role="region" aria-label="Illustrazioni per sprite" tabIndex={0}>
                <table>
                  <thead><tr><th>Fusione</th><th>Sprite</th><th>Illustrazioni</th><th>Approvate</th><th>Ultima immagine</th></tr></thead>
                  <tbody>{data.recentSprites.map((row) => (
                    <tr key={row.spriteId}>
                      <th scope="row"><Link to={`/gallery?${new URLSearchParams({ sprite: row.spriteId })}`}>{row.name}</Link></th>
                      <td className="mono">{formatSpriteId(row.spriteId)}</td><td>{row.illustrations}</td>
                      <td>{row.approved}</td><td>{dates.format(new Date(row.latest))}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
