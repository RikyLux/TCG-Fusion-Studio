import { CheckCircle2, Database, FlaskConical, KeyRound, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { useAdapters, useSettings, useUpdateSettings } from "../../api/hooks";
import type { Settings } from "../../api/types";
import { FluxFields } from "../../components/FluxFields";
import { ProviderChecks } from "../../components/ProviderChecks";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Segmented } from "../../components/ui/Segmented";
import { Spinner } from "../../components/ui/Spinner";
import { Stepper } from "../../components/ui/Stepper";
import { useToast } from "../../components/ui/Toast";
import { formatCost } from "../../lib/format";

export function SettingsPage() {
  const { data, isLoading } = useSettings();
  const { data: adapters = [] } = useAdapters();
  const update = useUpdateSettings();
  const toast = useToast();
  const [form, setForm] = useState<Settings>();

  useEffect(() => {
    if (data && !form) setForm(data.settings);
  }, [data, form]);

  if (isLoading || !data || !form)
    return (
      <div className="page page--center">
        <Spinner size={28} />
      </div>
    );

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => setForm({ ...form, [key]: value });
  const dirty = JSON.stringify(form) !== JSON.stringify(data.settings);
  const dpi = Math.round(form.exportWidth / 2.5);
  const available = data.providers.filter((p) => p.configured && (p.id !== "flux" || form.fluxEnabled)).map((p) => p.id);
  const falConfigured = data.providers.some((p) => p.id === "flux" && p.configured);

  const save = () =>
    update.mutate(form, {
      onSuccess: (saved) => {
        setForm(saved);
        toast.show({ tone: "success", title: "Impostazioni salvate" });
      },
      onError: (e) => toast.show({ tone: "error", title: "Salvataggio non riuscito", description: e.message }),
    });

  return (
    <div className="page settings">
      <header className="page__header">
        <div>
          <span className="eyebrow">Impostazioni</span>
          <h1>Provider, coda ed export</h1>
        </div>
        <Button variant="primary" icon={<Save size={16} />} onClick={save} disabled={!dirty} loading={update.isPending}>
          Salva
        </Button>
      </header>

      <div className="settings__grid">
        <section className="panel">
          <h3 className="panel__title">Generazione</h3>
          <div className="setting">
            <div>
              <strong>Provider predefinito</strong>
              <p className="muted small">Proposto per ogni nuova idea, modificabile caso per caso.</p>
            </div>
            <ProviderChecks
              label="Provider predefinito"
              value={form.defaultProvider}
              onChange={(v) => set("defaultProvider", v)}
              options={available}
            />
          </div>
          <div className="setting">
            <div>
              <strong>Immagini per variante</strong>
              <p className="muted small">Quantità predefinita di una nuova idea.</p>
            </div>
            <Stepper value={form.defaultQuantity} min={1} max={4} onChange={(v) => set("defaultQuantity", v)} label="Quantità predefinita" />
          </div>
        </section>

        <section className="panel">
          <h3 className="panel__title">Coda</h3>
          <div className="setting">
            <div>
              <strong>Job contemporanei</strong>
              <p className="muted small">Limite globale di richieste in esecuzione.</p>
            </div>
            <Stepper value={form.concurrency} min={1} max={8} onChange={(v) => set("concurrency", v)} label="Concorrenza globale" />
          </div>
          <div className="setting">
            <div>
              <strong>Per provider</strong>
              <p className="muted small">Evita i rate limit di un singolo servizio.</p>
            </div>
            <Stepper value={form.perProviderConcurrency} min={1} max={8} onChange={(v) => set("perProviderConcurrency", v)} label="Concorrenza per provider" />
          </div>
        </section>

        <section className="panel">
          <h3 className="panel__title">Export</h3>
          <div className="setting">
            <div>
              <strong>Larghezza PNG</strong>
              <p className="muted small">
                {form.exportWidth} × {Math.round((form.exportWidth * 7) / 5)} px · {dpi} DPI a 63,5 × 88,9 mm
              </p>
            </div>
            <Segmented
              size="sm"
              label="Larghezza export"
              value={String(form.exportWidth)}
              onChange={(v) => set("exportWidth", Number(v))}
              options={[
                { value: "750", label: "750" },
                { value: "1500", label: "1500" },
                { value: "2250", label: "2250" },
                { value: "3000", label: "3000" },
              ]}
            />
          </div>
          <div className="setting">
            <div>
              <strong>Adattamento al 5:7</strong>
              <p className="muted small">Riempimento dello spazio extra, senza deformare né tagliare.</p>
            </div>
            <Segmented
              size="sm"
              label="Sfondo export"
              value={form.exportBackground}
              onChange={(v) => set("exportBackground", v)}
              options={[
                { value: "blur", label: "Sfocato" },
                { value: "solid", label: "Tinta unita" },
              ]}
            />
          </div>
        </section>

        <section className="panel">
          <h3 className="panel__title">
            <KeyRound size={16} /> Provider AI
          </h3>
          <p className="muted small">Le API key restano sul server (file .env) e non sono mai inviate al browser.</p>
          <ul className="provider-list">
            {data.providers.map((p) => (
              <li key={p.id} className="provider-item">
                <div className="provider-item__head">
                  <strong>{p.label}</strong>
                  {!p.enabled ? (
                    <Badge tone="neutral">{p.configured ? "disattivato" : "configura API key"}</Badge>
                  ) : (
                    <Badge tone="success" icon={<CheckCircle2 size={12} />}>
                      configurato
                    </Badge>
                  )}
                </div>
                <span className="mono small">{p.model}</span>
                <span className="muted small">
                  Formati nativi {p.capabilities.nativeAspectRatios.join(", ")} · edit {p.capabilities.editing ? "sì" : "no"} ·{" "}
                  {p.id === "pixai" ? "crediti per task" : `costo/immagine ${formatCost(p.pricePerImage)}`}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel">
          <h3 className="panel__title"><FlaskConical size={16} /> FLUX e LoRA</h3>
          <label className="setting">
            <span>Abilita FLUX sperimentale</span>
            <input type="checkbox" checked={form.fluxEnabled} disabled={!falConfigured}
              onChange={(event) => set("fluxEnabled", event.target.checked)} />
          </label>
          {!falConfigured && <p className="muted small">Per attivarlo, imposta <code>FAL_KEY</code> sul server.</p>}
          {form.fluxEnabled && <>
            <FluxFields value={form.fluxDefaults} adapters={adapters} onChange={(value) => set("fluxDefaults", value)} />
            <div className="flux-fields">
              <label className="field">
                <span className="field__label">Budget per richiesta FLUX (USD)</span>
                <input className="input" type="number" step={0.01} min={0.01} max={1000} value={form.fluxBudgetUsd}
                  onChange={(event) => set("fluxBudgetUsd", Number(event.target.value))} />
              </label>
              <label className="field">
                <span className="field__label">Budget per training (USD)</span>
                <input className="input" type="number" step={0.01} min={0.01} max={1000} value={form.trainingBudgetUsd}
                  onChange={(event) => set("trainingBudgetUsd", Number(event.target.value))} />
              </label>
            </div>
          </>}
        </section>

        <section className="panel">
          <h3 className="panel__title">
            <Database size={16} /> Sorgente dati
          </h3>
          <p>{data.catalog.sourceLabel}</p>
          <p className="muted small">
            {data.catalog.pokemonCount} Pokémon · {data.catalog.fusionSpriteCount} sprite di fusione
          </p>
          {data.catalog.pokemonCount === 0 && (
            <p className="callout callout--info small">
              Scarica il catalogo FusionDex o imposta <code>IF_DATASET_PATH</code>.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
