import { AlertTriangle, Download, PencilLine, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { useInvalidateQueue } from "../../api/hooks";
import type { ArtDirection, ExportPreview, GalleryIdea, Illustration, Job, ProviderId } from "../../api/types";
import { Button } from "../../components/ui/Button";
import { Modal } from "../../components/ui/Modal";
import { Segmented } from "../../components/ui/Segmented";
import { Spinner } from "../../components/ui/Spinner";
import { useToast } from "../../components/ui/Toast";
import { newRequestKey } from "../../lib/format";
import { DirectionFields } from "../studio/DirectionFields";

interface DialogProps {
  illustration: Illustration;
  job: Job;
  onClose: () => void;
}

const providerOptions = [
  { value: "google", label: "Google" },
  { value: "openai", label: "OpenAI" },
] as const;

/** Chiave di idempotenza stabile per la durata del dialogo: un doppio click non duplica il job. */
function useRequestKey() {
  const [key] = useState(newRequestKey);
  return key;
}

export function EditDialog({ illustration, job, onClose }: DialogProps) {
  const [instructions, setInstructions] = useState("");
  const [provider, setProvider] = useState<ProviderId>(job.provider);
  const [busy, setBusy] = useState(false);
  const requestKey = useRequestKey();
  const invalidate = useInvalidateQueue();
  const toast = useToast();

  const submit = async () => {
    setBusy(true);
    try {
      await api.edit(illustration.id, instructions, requestKey, provider);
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
          <Button variant="primary" icon={<PencilLine size={16} />} loading={busy} disabled={!instructions.trim()} onClick={() => void submit()}>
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
        </div>
      </div>
    </Modal>
  );
}

export function RegenerateDialog({ illustration, job, idea, onClose }: DialogProps & { idea: GalleryIdea }) {
  const guided = job.variant === "guided";
  const [mode, setMode] = useState<"keep" | "change">("keep");
  const [direction, setDirection] = useState<ArtDirection>(idea.direction);
  const [provider, setProvider] = useState<ProviderId>(job.provider);
  const [busy, setBusy] = useState(false);
  const requestKey = useRequestKey();
  const invalidate = useInvalidateQueue();
  const toast = useToast();

  const submit = async () => {
    setBusy(true);
    try {
      await api.regenerate(illustration.id, requestKey, { provider, direction: guided && mode === "change" ? direction : undefined });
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
          <Button variant="primary" icon={<RefreshCw size={16} />} loading={busy} onClick={() => void submit()}>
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
          {mode === "change" && <DirectionFields value={direction} onChange={setDirection} />}
        </>
      ) : (
        <p className="callout callout--info small">Variante AI Creative: l'AI sceglie di nuovo in autonomia la direzione artistica.</p>
      )}
    </Modal>
  );
}

export function ExportDialog({ illustration, onClose }: Omit<DialogProps, "job">) {
  const [info, setInfo] = useState<ExportPreview>();
  const [error, setError] = useState<string | null>(null);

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
          <a className="btn btn--primary btn--md" href={api.exportUrl(illustration.id)} download>
            <Download size={16} />
            <span>Scarica PNG + crediti</span>
          </a>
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
              <p className="callout callout--warning small">
                <AlertTriangle size={14} /> L'adattamento al 5:7 è ampio: verifica che le bande di sfondo siano accettabili o rigenera l'immagine.
              </p>
            )}
            <p className="muted small">L'archivio include un file di testo con i dati della fusione, i crediti dello sprite e il prompt usato.</p>
          </dl>
        )}
      </div>
    </Modal>
  );
}
