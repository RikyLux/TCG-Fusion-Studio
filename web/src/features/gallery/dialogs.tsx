import { AlertTriangle, Download, FlaskConical, PencilLine, RefreshCw } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { queryKeys, useAdapters, useInvalidateQueue, useSettings } from "../../api/hooks";
import type { ArtDirection, ExportPreview, FluxOptions, GalleryIdea, Illustration, Job, PixAIOptions, ProviderId } from "../../api/types";
import { defaultFlux, FluxFields } from "../../components/FluxFields";
import { defaultPixAI, PixAIFields, validPixAI } from "../../components/PixAIFields";
import { Button } from "../../components/ui/Button";
import { Modal } from "../../components/ui/Modal";
import { Segmented } from "../../components/ui/Segmented";
import { Spinner } from "../../components/ui/Spinner";
import { useToast } from "../../components/ui/Toast";
import { newRequestKey, providerLabel } from "../../lib/format";
import { DirectionFields } from "../studio/DirectionFields";
import { usePromptPreview } from "../studio/usePromptPreview";

interface DialogProps {
  illustration: Illustration;
  job: Job;
  onClose: () => void;
}

function useProviderOptions() {
  const { data } = useSettings();
  return data?.providers.filter((provider) => provider.enabled)
    .map(({ id }) => ({ value: id, label: providerLabel[id] })) ?? [];
}

/** Chiave di idempotenza stabile per la durata del dialogo: un doppio click non duplica il job. */
function useRequestKey() {
  const [key] = useState(newRequestKey);
  return key;
}

export function EditDialog({ illustration, job, onClose }: DialogProps) {
  const [instructions, setInstructions] = useState("");
  const [provider, setProvider] = useState<ProviderId>(job.provider);
  const [pixai, setPixAI] = useState<PixAIOptions>(job.pixai ?? defaultPixAI);
  const [busy, setBusy] = useState(false);
  const requestKey = useRequestKey();
  const invalidate = useInvalidateQueue();
  const toast = useToast();
  const providerOptions = useProviderOptions();

  const submit = async () => {
    setBusy(true);
    try {
      await api.edit(illustration.id, instructions, requestKey, provider, provider === "pixai" ? pixai : undefined);
      invalidate();
      toast.show({ tone: "success", title: "Modifica in coda", description: "Verrà salvata come nuova versione." });
      onClose();
    } catch (error) {
      toast.show({ tone: "error", title: "Impossibile richiedere la modifica", description: (error as Error).message });
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`Richiedi modifiche · v${illustration.version}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Annulla
          </Button>
          <Button variant="primary" icon={<PencilLine size={16} />} loading={busy}
            disabled={!instructions.trim() || !providerOptions.some(({ value }) => value === provider) ||
              (provider === "pixai" && !validPixAI(pixai))} onClick={() => void submit()}>
            Invia modifica
          </Button>
        </>
      }
    >
      <div className="dialog-split">
        <img src={illustration.url} alt="Versione da modificare" className="dialog-split__image" />
        <div className="dialog-split__form">
          <p className="muted">
            L'illustrazione attuale viene inviata come immagine 1 e lo sprite originale come riferimento di design. Verranno applicate solo le
            modifiche richieste.
          </p>
          <label className="field">
            <span className="field__label">Modifiche richieste</span>
            <textarea
              className="input textarea"
              rows={5}
              autoFocus
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="es. rendi il cielo più tempestoso, aggiungi foglie che cadono, sposta la luce a sinistra…"
              maxLength={1200}
            />
          </label>
          <div className="field">
            <span className="field__label">Provider</span>
            <Segmented size="sm" label="Provider" value={provider} options={providerOptions} onChange={setProvider} />
          </div>
          {provider === "pixai" && <PixAIFields value={pixai} onChange={setPixAI} />}
        </div>
      </div>
    </Modal>
  );
}

export function RegenerateDialog({ illustration, job, idea, onClose }: DialogProps & { idea: GalleryIdea }) {
  const guided = job.variant === "guided";
  const [mode, setMode] = useState<"keep" | "change">("keep");
  const [direction, setDirection] = useState<ArtDirection>(job.direction ?? idea.direction);
  const [provider, setProvider] = useState<ProviderId>(job.provider);
  const [flux, setFlux] = useState<FluxOptions | undefined>(job.flux);
  const [pixai, setPixAI] = useState<PixAIOptions>(job.pixai ?? defaultPixAI);
  const [acceptedConflicts, setAcceptedConflicts] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const requestKey = useRequestKey();
  const invalidate = useInvalidateQueue();
  const toast = useToast();
  const { data: settings } = useSettings();
  const providerOptions = useProviderOptions();
  const ready = providerOptions.some(({ value }) => value === provider);
  const { data: adapters = [] } = useAdapters(provider === "flux");
  const fluxOptions = provider === "flux" ? flux ?? settings?.settings.fluxDefaults ?? defaultFlux : undefined;
  const pixaiOptions = provider === "pixai" ? pixai : undefined;
  const invalidPixAI = !!pixaiOptions && !validPixAI(pixaiOptions);
  const changed = guided && mode === "change";
  const preview = usePromptPreview({ mode: changed ? "custom" : "auto", direction: changed ? direction : {},
    variants: [changed ? "guided" : "creative"], providers: ready && !invalidPixAI ? provider : [], quantity: 1, flux: fluxOptions, pixai: pixaiOptions });
  const blocked = changed && preview.conflicts.some((conflict) => !conflict.overridable || !acceptedConflicts.includes(conflict.id));

  const submit = async () => {
    setBusy(true);
    try {
      await api.regenerate(illustration.id, requestKey, {
        provider, direction: changed ? direction : undefined, acceptedConflicts: changed ? acceptedConflicts : undefined, flux: fluxOptions,
        pixai: pixaiOptions,
      });
      invalidate();
      toast.show({ tone: "success", title: "Rigenerazione in coda", description: "Riparte dallo sprite originale." });
      onClose();
    } catch (error) {
      toast.show({ tone: "error", title: "Impossibile rigenerare", description: (error as Error).message });
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title="Rigenera da zero"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Annulla
          </Button>
          <Button variant="primary" icon={<RefreshCw size={16} />} loading={busy}
            disabled={!ready || blocked || invalidPixAI || Boolean(preview.error) || ((changed || provider === "flux") && preview.loading)} onClick={() => void submit()}>
            Rigenera
          </Button>
        </>
      }
    >
      <p className="muted">
        La nuova immagine parte dallo sprite originale, senza usare questa illustrazione come riferimento. Il risultato sarà la versione successiva di
        questa linea.
      </p>
      <div className="field">
        <span className="field__label">Provider</span>
        <Segmented size="sm" label="Provider" value={provider} options={providerOptions} onChange={setProvider} />
      </div>
      {guided ? (
        <>
          <div className="field">
            <span className="field__label">Indicazioni</span>
            <Segmented
              size="sm"
              label="Indicazioni"
              value={mode}
              onChange={setMode}
              options={[
                { value: "keep", label: "Mantieni le stesse" },
                { value: "change", label: "Modifica" },
              ]}
            />
          </div>
          {mode === "change" && <DirectionFields value={direction} onChange={(value) => { setDirection(value); setAcceptedConflicts([]); }} />}
        </>
      ) : (
        <p className="callout callout--info small">Variante AI Creative: l'AI sceglie di nuovo in autonomia la direzione artistica.</p>
      )}
      {fluxOptions && <FluxFields value={fluxOptions} adapters={adapters} onChange={setFlux} />}
      {pixaiOptions && <PixAIFields value={pixaiOptions} onChange={setPixAI} />}
      {preview.error && <p className="callout callout--danger small">{preview.error}</p>}
      {changed && preview.conflicts.map((conflict) => (
        <p className="callout callout--warning small" key={conflict.id}>
          {conflict.message} {conflict.overridable && <label>
            <input type="checkbox" checked={acceptedConflicts.includes(conflict.id)} onChange={(event) =>
              setAcceptedConflicts((current) => event.target.checked ? [...current, conflict.id] : current.filter((id) => id !== conflict.id))} />
            Conferma
          </label>}
        </p>
      ))}
    </Modal>
  );
}

export function ExportDialog({ illustration, onClose }: Omit<DialogProps, "job">) {
  const [info, setInfo] = useState<ExportPreview>();
  const [error, setError] = useState<string | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const download = info && illustration.reviewStatus === "approved" && (!info.needsReview || reviewed);

  useEffect(() => {
    api.exportInfo(illustration.id).then(setInfo, (e: Error) => setError(e.message));
  }, [illustration.id]);

  return (
    <Modal
      open
      onClose={onClose}
      title="Export per stampa"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Chiudi
          </Button>
          {download ? <a className="btn btn--primary btn--md" href={api.exportUrl(illustration.id)} download>
            <Download size={16} />
            <span>Scarica PNG + crediti</span>
          </a> : <Button icon={<Download size={16} />} disabled>Scarica PNG + crediti</Button>}
        </>
      }
    >
      <div className="export">
        <div className="export__preview">
          {info ? <img src={info.previewUrl} alt="Anteprima export 5:7" /> : error ? <p className="callout callout--danger">{error}</p> : <Spinner size={24} />}
        </div>
        {info && (
          <dl className="export__meta">
            <div>
              <dt>Formato</dt>
              <dd>
                PNG {info.width} × {info.height} px · 5:7
              </dd>
            </div>
            <div>
              <dt>Stampa</dt>
              <dd>63,5 × 88,9 mm · {Math.round(info.width / 2.5)} DPI</dd>
            </div>
            <div>
              <dt>Adattamento</dt>
              <dd>{(info.paddingRatio * 100).toFixed(1)}% di sfondo esteso, nessun taglio né deformazione</dd>
            </div>
            {info.needsReview && (
              <label className="callout callout--warning small">
                <AlertTriangle size={14} /> <input type="checkbox" checked={reviewed} onChange={(event) => setReviewed(event.target.checked)} />
                Ho verificato l'adattamento al 5:7
              </label>
            )}
            {illustration.reviewStatus !== "approved" && <p className="muted small">Approva l'illustrazione in galleria per scaricarla.</p>}
            <p className="muted small">L'archivio include un file di testo con i dati della fusione, i crediti dello sprite e il prompt usato.</p>
          </dl>
        )}
      </div>
    </Modal>
  );
}

export function TrainingSampleDialog({ illustration, onClose }: Omit<DialogProps, "job">) {
  const [permission, setPermission] = useState("");
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const client = useQueryClient();
  const submit = async () => {
    setBusy(true);
    try {
      await api.includeSample(illustration.id, permission, instruction || undefined);
      void client.invalidateQueries({ queryKey: queryKeys.experiments });
      onClose();
    } catch (reason) {
      setError((reason as Error).message);
      setBusy(false);
    }
  };
  return <Modal open onClose={onClose} title="Includi nel dataset training"
    footer={<Button variant="primary" icon={<FlaskConical size={16} />} disabled={!permission.trim()} loading={busy} onClick={() => void submit()}>
      Includi coppia
    </Button>}>
    <label className="field">
      <span className="field__label">Riferimento all'autorizzazione per il training</span>
      <input className="input" value={permission} maxLength={500} onChange={(event) => setPermission(event.target.value)} />
    </label>
    <label className="field">
      <span className="field__label">Istruzione per la trasformazione (facoltativa)</span>
      <textarea className="input textarea" rows={3} value={instruction} maxLength={1000} onChange={(event) => setInstruction(event.target.value)} />
    </label>
    {error && <p className="callout callout--danger">{error}</p>}
  </Modal>;
}
