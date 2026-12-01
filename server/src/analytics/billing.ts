import { GoogleAuth } from "google-auth-library";
import { z } from "zod";
import { config } from "../config.js";
import { json, now, type Database } from "../db/index.js";
import type { ProviderBilling } from "../domain.js";
import { AppError } from "../lib/errors.js";

type Provider = ProviderBilling["provider"];
type Report = NonNullable<ProviderBilling["report"]>;

const storageKey = (provider: Provider) => `analytics.billing.${provider}`;
const billingScope = (provider: Provider) => {
  const { openaiProject, openaiAdminKey, openaiKeyId, googleProject, googleTable, googleServiceId } = config.billing;
  if (provider === "openai") return openaiProject && openaiAdminKey ? JSON.stringify([openaiProject, openaiKeyId]) : undefined;
  return googleProject && googleTable ? JSON.stringify([googleProject, googleTable, googleServiceId]) : undefined;
};

export function readProviderBilling(db: Database): ProviderBilling[] {
  return (["google", "openai"] as const).map((provider) => {
    const scope = billingScope(provider);
    const value = db.get<{ value: string }>("SELECT value FROM settings WHERE key = ?", storageKey(provider));
    const stored = json.parse<{ scope: string; report: Report } | null>(value?.value, null);
    return { provider, configured: !!scope, report: scope && stored?.scope === scope ? stored.report : null };
  });
}

function firstDay(db: Database, provider: Provider) {
  return db.get<{ from: string | null }>(`
    SELECT DATE(MIN(ts)) AS "from" FROM (
      SELECT created_at AS ts FROM api_usage WHERE provider = ?
      UNION ALL
      SELECT COALESCE(j.started_at, i.created_at) FROM illustrations i JOIN jobs j ON j.id = i.job_id
      WHERE j.provider = ? AND j.model NOT LIKE 'mock:%' AND COALESCE(json_extract(i.metadata, '$.mock'), 0) = 0
      UNION ALL
      SELECT a.created_at FROM sprite_analyses a LEFT JOIN sprite_analysis_details d USING (cache_key)
      WHERE ? = 'google' AND a.model NOT LIKE 'mock:%' AND COALESCE(json_extract(d.metadata, '$.mock'), 0) = 0
    )`, provider, provider, provider)?.from;
}

const openaiPage = z.object({
  data: z.array(z.object({ results: z.array(z.object({
    amount: z.object({ currency: z.string(), value: z.number() }),
  })) })),
  has_more: z.boolean(),
  next_page: z.string().nullish(),
});

async function openAiCharges(from: string) {
  const { openaiAdminKey, openaiProject, openaiKeyId } = config.billing;
  const endpoint = new URL("https://api.openai.com/v1/organization/costs");
  endpoint.searchParams.set("start_time", String(Date.parse(from) / 1000));
  endpoint.searchParams.set("limit", "180");
  endpoint.searchParams.set("project_ids[]", openaiProject!);
  if (openaiKeyId) endpoint.searchParams.set("api_key_ids[]", openaiKeyId);
  const signal = AbortSignal.timeout(15_000);
  const pages = new Set<string>();
  let total: number | null = null;
  for (;;) {
    const response = await fetch(endpoint, { headers: { Authorization: `Bearer ${openaiAdminKey}` }, signal, redirect: "error" });
    if (!response.ok) throw new AppError(502, "billing_openai", `OpenAI Costs ha risposto con HTTP ${response.status}.`);
    const page = openaiPage.parse(await response.json());
    for (const { results } of page.data) {
      for (const { amount } of results) {
        if (amount.currency.toLowerCase() !== "usd") throw new Error("Valuta inattesa");
        total = (total ?? 0) + amount.value;
      }
    }
    if (!page.has_more) return total;
    if (!page.next_page || pages.has(page.next_page)) throw new Error("Paginazione OpenAI inattesa");
    pages.add(page.next_page);
    endpoint.searchParams.set("page", page.next_page);
  }
}

const googleAuth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/bigquery"] });
const bigQueryResponse = z.object({
  jobComplete: z.boolean(),
  jobReference: z.object({ jobId: z.string(), location: z.string().optional() }).optional(),
  rows: z.array(z.object({ f: z.array(z.object({ v: z.union([z.string(), z.number()]).nullish() })) })).optional(),
});
const param = (name: string, value: string, type = "STRING") => ({
  name, parameterType: { type }, parameterValue: { value },
});

async function googleCharges(from: string) {
  const { googleTable, googleProject, googleLocation, googleServiceId, googleMaxBytes } = config.billing;
  if (!googleTable || !/^[a-z][a-z0-9-]*\.\w+\.\w+$/.test(googleTable)) {
    throw new AppError(400, "billing_table", "Indica la tabella BigQuery di fatturazione nel formato progetto.dataset.tabella.");
  }
  const project = googleTable.split(".")[0]!;
  const endpoint = `https://bigquery.googleapis.com/bigquery/v2/projects/${project}/queries`;
  const client = await googleAuth.getClient();
  const signal = AbortSignal.timeout(20_000);
  const query = `
    SELECT SUM(SAFE_DIVIDE(
      cost + COALESCE((SELECT SUM(credit.amount) FROM UNNEST(credits) AS credit), 0),
      IF(currency = 'USD', 1, currency_conversion_rate)
    ))
    FROM \`${googleTable}\`
    WHERE project.id = @project AND usage_start_time >= TIMESTAMP(@from) AND cost_type = 'regular'
      AND (IF(@service = '', LOWER(service.description) IN ('gemini api', 'generative language api'), service.id = @service))`;
  const response = await client.request({ method: "POST", url: endpoint, signal, data: {
    query, useLegacySql: false, location: googleLocation, timeoutMs: 8000, maximumBytesBilled: googleMaxBytes,
    parameterMode: "NAMED", queryParameters: [param("project", googleProject!), param("from", from, "DATE"), param("service", googleServiceId ?? "")],
  } });
  let result = bigQueryResponse.parse(response.data);
  const job = result.jobReference;
  while (!result.jobComplete && job) {
    const resultsUrl = new URL(`${endpoint}/${encodeURIComponent(job.jobId)}`);
    if (job.location ?? googleLocation) resultsUrl.searchParams.set("location", (job.location ?? googleLocation)!);
    resultsUrl.searchParams.set("timeoutMs", "4000");
    result = bigQueryResponse.parse((await client.request({ url: resultsUrl.href, signal })).data);
  }
  if (!result.jobComplete) throw new Error("Query BigQuery incompleta");
  const cost = result.rows?.[0]?.f[0]?.v;
  if (cost == null) return null;
  const total = Number(cost);
  if (!Number.isFinite(total)) throw new Error("Importo BigQuery inatteso");
  return total;
}

export async function syncProviderBilling(db: Database, provider: Provider) {
  const scope = billingScope(provider);
  if (!scope) throw new AppError(409, "billing_not_configured", "Configura il progetto di fatturazione nel file .env.");
  const from = firstDay(db, provider);
  if (!from) throw new AppError(409, "billing_no_usage", "Lo Studio non ha ancora registrato richieste per questo provider.");
  let totalUsd: number | null;
  try {
    totalUsd = await (provider === "openai" ? openAiCharges(from) : googleCharges(from));
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(502, "billing_unavailable", provider === "google"
      ? "BigQuery non ha restituito il costo. Controlla credenziali ADC, permessi, dataset e limite di byte per query."
      : "OpenAI Costs non ha restituito il costo del progetto.");
  }
  const report: Report = { totalUsd, from, syncedAt: now() };
  db.run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    storageKey(provider), json.stringify({ scope, report }));
  return { provider, configured: true, report } satisfies ProviderBilling;
}
