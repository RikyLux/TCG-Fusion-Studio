import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, FlaskConical, Layers, Play, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api/client";
import { queryKeys, useInvalidateQueue, useSettings } from "../../api/hooks";
import type { DatasetSplit, FluxOptions, LoraAdapter, LoraKind, LoraValidation, ProviderChoice, TrainingDataset, TrainingRun } from "../../api/types";
import { defaultFlux, FluxFields, loraKindLabel } from "../../components/FluxFields";
import { ProviderChecks } from "../../components/ProviderChecks";
import { Button } from "../../components/ui/Button";
import { Modal } from "../../components/ui/Modal";
import { Spinner } from "../../components/ui/Spinner";
import { useToast } from "../../components/ui/Toast";
import { formatCost, formatSpriteId, newRequestKey, providerLabel, selectedProviders } from "../../lib/format";

type ModalState = { kind: "register" } | { kind: "validate"; adapter: LoraAdapter } |
  { kind: "quote"; dataset: TrainingDataset } | { kind: "confirm"; run: TrainingRun } | { kind: "benchmark"; dataset: TrainingDataset };
type Action = (task: () => Promise<unknown>, close?: boolean) => void;
const splits: DatasetSplit[] = ["train", "validation", "test"];
const splitLabel = { train: "Training", validation: "Validazione", test: "Test" };
const runLabel: Record<TrainingRun["status"], string> = {
  quoted: "Preventivo", submitting: "Invio", queued: "In coda", running: "In esecuzione",
  completed: "Completato", failed: "Fallito", uncertain: "Invio da verificare",
};
const isRunning = (status: TrainingRun["status"]) => ["submitting", "queued", "running"].includes(status);

function TrainingRow({ value, onConfirm, refresh }: { value: TrainingRun; onConfirm: (run: TrainingRun) => void; refresh: () => void }) {
  const active = isRunning(value.status);
  const { data } = useQuery({
    queryKey: ["training-run", value.id], queryFn: () => api.trainingStatus(value.id),
    enabled: active, refetchInterval: (query) => query.state.data && !isRunning(query.state.data.status) ? false : 6000,
  });
  const run = active ? data ?? value : value;
  const settled = active && !isRunning(run.status);
  useEffect(() => { if (settled) refresh(); }, [settled, refresh]);
  return <article className="lab-item">
    <div><h3>{run.name} · {run.version}</h3>
      <p className="muted small">{runLabel[run.status]} · {run.steps} passi · stima {formatCost(run.estimateUsd)}</p>
      {run.error && <p className="callout callout--warning small">{run.error}</p>}
    </div>
    {run.status === "quoted" && <Button size="sm" onClick={() => onConfirm(run)}>Rivedi preventivo</Button>}
  </article>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span className="field__label">{label}</span>{children}</label>;
}

function AdapterForm({ action, dataset }: { action: Action; dataset?: TrainingDataset }) {
  const [values, setValues] = useState({ name: "", version: "v1", trigger: "", kind: "sprite-to-art" as LoraKind, checkpoint: "base" as LoraAdapter["checkpoint"], url: "", steps: 1000 });
  const set = <K extends keyof typeof values>(key: K, value: typeof values[K]) => setValues((old) => ({ ...old, [key]: value }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (dataset) {
      action(() => api.trainingQuote({ datasetId: dataset.id, name: values.name, version: values.version,
        kind: values.kind, trigger: values.trigger, steps: values.steps }), true);
    } else {
      const { steps: _steps, ...adapter } = values;
      action(() => api.registerAdapter(adapter), true);
    }
  };
  return <form className="lab-form" onSubmit={submit}>
    {dataset && <p className="muted small">{dataset.name} · {dataset.counts.train} coppie riservate al training</p>}
    <div className="flux-fields">
      <Field label="Nome"><input className="input" required maxLength={80} value={values.name} onChange={(e) => set("name", e.target.value)} /></Field>
      <Field label="Versione"><input className="input" required maxLength={40} value={values.version} onChange={(e) => set("version", e.target.value)} /></Field>
      <Field label="Tipo di LoRA"><select className="input" value={values.kind} onChange={(e) => set("kind", e.target.value as LoraKind)}>
        <option value="sprite-to-art">Sprite-to-Art</option><option value="style">Stile</option>
      </select></Field>
      <Field label="Trigger (facoltativo)"><input className="input" maxLength={80} value={values.trigger} onChange={(e) => set("trigger", e.target.value)} /></Field>
      {dataset ? <Field label="Passi di training">
        <input className="input" type="number" required min={100} max={5000} value={values.steps} onChange={(e) => set("steps", Number(e.target.value))} />
      </Field> : <Field label="Checkpoint compatibile"><select className="input" value={values.checkpoint} onChange={(e) => set("checkpoint", e.target.value as LoraAdapter["checkpoint"])}>
        <option value="base">FLUX 3 Klein Base</option><option value="distilled">FLUX 3 Klein Distilled</option>
      </select></Field>}
    </div>
    {!dataset && <Field label="URL dei pesi su fal.media"><input className="input" type="url" required value={values.url} onChange={(e) => set("url", e.target.value)} /></Field>}
    <Button type="submit" variant="primary">{dataset ? "Calcola preventivo" : "Registra versione"}</Button>
  </form>;
}

const validationDefaults: LoraValidation = { fidelity: 3, style: 3, variety: 3, reviewSeconds: 0, approvedCostUsd: 0, notes: "" };
function ValidationForm({ adapter, action }: { adapter: LoraAdapter; action: Action }) {
  const [form, set] = useState(adapter.validation ?? validationDefaults);
  const fields = [
    ["fidelity", "Fedeltà anatomica", 1, 5, 1], ["style", "Rispetto dello stile", 1, 5, 1], ["variety", "Varietà di posa e sfondo", 1, 5, 1],
    ["reviewSeconds", "Tempo di revisione (secondi)", 0, 86400, 1], ["approvedCostUsd", "Costo per artwork approvato (USD)", 0, 1000, 0.001],
  ] as const;
  return <form className="lab-form" onSubmit={(event) => {
    event.preventDefault();
    action(() => api.validateAdapter(adapter.id, form), true);
  }}>
    <div className="flux-fields">
      {fields.map(([key, title, min, max, step]) => <Field label={title} key={key}>
        <input className="input" type="number" required min={min} max={max} step={step} value={form[key]}
          onChange={(event) => set({ ...form, [key]: Number(event.target.value) })} />
      </Field>)}
    </div>
    <Field label="Esiti del confronto e riferimenti ai risultati">
      <textarea className="input textarea" rows={3} maxLength={1500} value={form.notes} onChange={(event) => set({ ...form, notes: event.target.value })} />
    </Field>
    <Button type="submit" variant="primary">Salva valutazione</Button>
  </form>;
}

function BenchmarkForm({ dataset, adapters, action }: { dataset: TrainingDataset; adapters: LoraAdapter[]; action: Action }) {
  const { data: settings } = useSettings();
  const available = settings?.providers.filter((provider) => provider.enabled).map(({ id }) => id) ?? [];
  const { data: samples = [], isLoading, error } = useQuery({ queryKey: ["benchmark", dataset.id], queryFn: () => api.benchmarkSamples(dataset.id) });
  const [selection, setSelection] = useState("");
  const [chosen, setChosen] = useState<ProviderChoice>();
  const [flux, setFlux] = useState<FluxOptions>();
  const [key] = useState(newRequestKey);
  const providers = chosen ?? available;
  const usesFlux = selectedProviders(providers).includes("flux");
  const options = flux ?? settings?.settings.fluxDefaults ?? defaultFlux;
  const finalOptions = { ...options, adapters: options.adapters.filter(({ id }) => adapters.some((adapter) => adapter.id === id && adapter.datasetId)) };
  const illustrationId = selection || samples[0]?.illustrationId;
  if (isLoading) return <Spinner size={24} />;
  if (error) return <p className="callout callout--danger">{error.message}</p>;
  return <form className="lab-form" onSubmit={(event) => {
    event.preventDefault();
    if (illustrationId) action(() => api.benchmark(dataset.id, { illustrationId, providers, flux: usesFlux ? finalOptions : undefined, requestKey: key }), true);
  }}>
    <Field label="Fusione riservata">
      <select className="input" value={illustrationId ?? ""} onChange={(event) => setSelection(event.target.value)}>
        {samples.map((sample) => <option value={sample.illustrationId} key={sample.illustrationId}>{sample.fusionName} · {splitLabel[sample.split]}</option>)}
      </select>
    </Field>
    <ProviderChecks label="Provider benchmark" value={providers} options={available} onChange={setChosen} />
    {usesFlux && <FluxFields value={finalOptions} adapters={adapters.filter((adapter) => adapter.datasetId)} onChange={setFlux} />}
    {usesFlux && finalOptions.adapters.length > 0 && <p className="muted small">Il confronto include una generazione FLUX senza LoRA.</p>}
    <Button type="submit" variant="primary" icon={<Play size={16} />} disabled={!illustrationId || !selectedProviders(providers).length}>
      Avvia benchmark
    </Button>
  </form>;
}

export function ExperimentsPage() {
  const { data, isLoading, error } = useQuery({ queryKey: queryKeys.experiments, queryFn: api.experiments });
  const { data: settings } = useSettings();
  const client = useQueryClient();
  const invalidateQueue = useInvalidateQueue();
  const toast = useToast();
  const [name, setName] = useState("");
  const [modal, setModal] = useState<ModalState>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const open = (next: ModalState) => { setFailure(""); setModal(next); };
  const close = () => { if (!busy) { setModal(undefined); setFailure(""); } };
  const refresh = () => {
    void client.invalidateQueries({ queryKey: queryKeys.experiments });
    void client.invalidateQueries({ queryKey: queryKeys.adapters });
  };
  const action: Action = (task, dismiss) => {
    if (busy) return;
    setBusy(true);
    setFailure("");
    void task().then(() => {
      refresh();
      if (modal?.kind === "benchmark") {
        invalidateQueue();
        toast.show({ tone: "success", title: "Benchmark in coda" });
      }
      if (dismiss) setModal(undefined);
    }, (reason: Error) => setFailure(reason.message)).finally(() => setBusy(false));
  };
  if (isLoading) return <div className="page page--center"><Spinner size={26} /></div>;
  if (!data) return <div className="page"><p className="callout callout--danger">{error?.message ?? "Laboratorio non disponibile."}</p></div>;
  const falEnabled = Boolean(settings?.providers.some((provider) => provider.id === "flux" && provider.enabled));
  const title = modal?.kind === "register" ? "Registra un adattatore" : modal?.kind === "validate" ? "Valutazione LoRA"
    : modal?.kind === "quote" ? "Preventivo training" : modal?.kind === "confirm" ? "Conferma training su fal.ai" : "Benchmark";
  return <div className="page lab">
    <header className="page__header"><h1>Laboratorio FLUX</h1><Link to="/settings" className="btn btn--ghost btn--md">Impostazioni FLUX</Link></header>
    {failure && !modal && <p className="callout callout--danger" role="alert">{failure}</p>}
    <div className="lab-grid">
      <section className="panel lab-panel">
        <h2 className="panel__title"><Archive size={18} /> Dataset</h2>
        <form className="lab-inline" onSubmit={(event) => {
          event.preventDefault();
          action(async () => { await api.freezeDataset(name); setName(""); });
        }}>
          <input className="input" aria-label="Nome della versione" placeholder="Nome della versione" required maxLength={100} value={name}
            onChange={(event) => setName(event.target.value)} />
          <Button type="submit" variant="primary" disabled={!data.samples.some((sample) => sample.eligible) || busy}>Congela versione</Button>
        </form>
        {!data.samples.length && <p className="muted">Aggiungi dalla galleria le coppie approvate e autorizzate al training.</p>}
        {data.samples.map((sample) => <article className="lab-item" key={sample.illustrationId}>
          <div className="lab-pair"><img src={sample.spriteUrl} alt="Sprite" loading="lazy" /><img src={sample.illustrationUrl} alt="Illustrazione" loading="lazy" /></div>
          <div className="lab-grow">
            <h3>{sample.fusionName}</h3>
            <p className="muted small">{formatSpriteId(sample.spriteId)} · {providerLabel[sample.provider]} · {sample.credit}</p>
            <p className="small">{sample.instruction}</p>
            {!sample.eligible && <p className="muted small">In attesa di approvazione</p>}
          </div>
          <Button size="sm" iconOnly icon={<Trash2 size={16} />} disabled={busy} onClick={() => action(() => api.excludeSample(sample.illustrationId))}>Escludi coppia</Button>
        </article>)}
        {data.datasets.map((dataset) => <article className="lab-version" key={dataset.id}>
          <h3>{dataset.name}</h3>
          <p className="muted small">{dataset.id} · {dataset.omittedDuplicates} duplicati esclusi</p>
          <div className="provider-checks">
            {splits.map((split) => <a key={split} href={api.datasetArchive(dataset.id, split)} download className="btn btn--secondary btn--sm">
              {splitLabel[split]} · {dataset.counts[split]}
            </a>)}
            <a href={api.datasetManifest(dataset.id)} download={`${dataset.id}.json`} className="btn btn--ghost btn--sm">Manifesto</a>
          </div>
          <div className="provider-checks">
            <Button size="sm" onClick={() => open({ kind: "quote", dataset })}>Crea preventivo</Button>
            <Button size="sm" disabled={!dataset.counts.validation && !dataset.counts.test} onClick={() => open({ kind: "benchmark", dataset })}>Confronta benchmark</Button>
          </div>
        </article>)}
      </section>
      <section className="panel lab-panel">
        <div className="lab-inline"><h2 className="panel__title"><Layers size={18} /> Libreria LoRA</h2>
          <Button size="sm" onClick={() => open({ kind: "register" })}>Registra</Button>
        </div>
        {!data.adapters.length && <p className="muted">Gli adattatori registrati e quelli prodotti dai training compaiono qui.</p>}
        {data.adapters.map((adapter) => <article className="lab-item" key={adapter.id}>
          <div className="lab-grow"><h3>{adapter.name} · {adapter.version}</h3>
            <p className="muted small">FLUX 3 Klein {adapter.checkpoint} · {loraKindLabel[adapter.kind]} · {adapter.validation ? "Validato" : "Da validare"}</p>
            <p className="small">{adapter.trigger && `Trigger ${adapter.trigger} · `}{adapter.datasetId ?? "Adattatore importato"} · stima training {formatCost(adapter.trainingCostUsd)}</p>
            {adapter.validation && <p className="small">
              Fedeltà {adapter.validation.fidelity}/5 · Stile {adapter.validation.style}/5 · Varietà {adapter.validation.variety}/5 · {adapter.validation.reviewSeconds}s · {formatCost(adapter.validation.approvedCostUsd)}/approvata
              {adapter.validation.notes && <><br />{adapter.validation.notes}</>}
            </p>}
          </div>
          <Button size="sm" onClick={() => open({ kind: "validate", adapter })}>Valuta</Button>
        </article>)}
        <h2 className="panel__title"><FlaskConical size={18} /> Training</h2>
        {!falEnabled && <p className="muted small">Per avviare un training, configura FAL_KEY e abilita FLUX nelle impostazioni.</p>}
        {data.runs.map((run) => <TrainingRow key={run.id} value={run} refresh={refresh} onConfirm={(value) => open({ kind: "confirm", run: value })} />)}
      </section>
    </div>
    {modal && <Modal open onClose={close} title={title} size={modal.kind === "benchmark" ? "lg" : "md"}>
      <fieldset disabled={busy} className="lab-form">
        {modal.kind === "register" && <AdapterForm action={action} />}
        {modal.kind === "validate" && <ValidationForm adapter={modal.adapter} action={action} />}
        {modal.kind === "quote" && <AdapterForm dataset={modal.dataset} action={action} />}
        {modal.kind === "benchmark" && <BenchmarkForm dataset={modal.dataset} adapters={data.adapters} action={action} />}
        {modal.kind === "confirm" && <>
          <p>{modal.run.name} · {modal.run.version} · {modal.run.steps} passi</p>
          <p>Verrà inviata a fal.ai la porzione training della versione <code>{modal.run.datasetId}</code>.</p>
          <p>Stima <strong>{formatCost(modal.run.estimateUsd)}</strong> · Budget {formatCost(settings?.settings.trainingBudgetUsd)}</p>
          <Button variant="primary" icon={<Play size={16} />} disabled={!falEnabled || modal.run.estimateUsd > (settings?.settings.trainingBudgetUsd ?? 0)}
            onClick={() => action(() => api.confirmTraining(modal.run.id, modal.run.estimateUsd), true)}>
            Conferma {formatCost(modal.run.estimateUsd)} e avvia
          </Button>
        </>}
      </fieldset>
      {failure && <p className="callout callout--danger" role="alert">{failure}</p>}
    </Modal>}
  </div>;
}
