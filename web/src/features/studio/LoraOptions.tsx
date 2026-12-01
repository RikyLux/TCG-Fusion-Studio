import { Link } from "react-router-dom";
import { useUpdateSettings } from "../../api/hooks";
import type { LoraAdapter, ProviderStatus } from "../../api/types";
import { defaultFlux, FluxFields } from "../../components/FluxFields";
import { defaultPixAI, PixAIFields } from "../../components/PixAIFields";
import { ProviderChecks } from "../../components/ProviderChecks";
import { Button } from "../../components/ui/Button";
import { selectedProviders } from "../../lib/format";
import type { IdeaDraft } from "./ideaDraft";

const labels = { flux: "FLUX Klein · LoRA", pixai: "PixAI · LoRA" };

export function LoraOptions({ draft, providers, adapters, onChange, disabled }: {
  draft: IdeaDraft;
  providers: ProviderStatus[];
  adapters: LoraAdapter[];
  onChange: (patch: Partial<IdeaDraft>) => void;
  disabled: boolean;
}) {
  const enable = useUpdateSettings();
  const selected = selectedProviders(draft.providers);
  const available = providers.filter(({ enabled }) => enabled).map(({ id }) => id);
  const fal = providers.find(({ id }) => id === "flux");
  const canEnableFlux = fal?.configured && !fal.enabled;
  const flux = draft.flux ?? defaultFlux;
  return (
    <section className="studio-lora" aria-label="Provider e LoRA">
      <h3>Provider</h3>
      <ProviderChecks label="Provider" value={draft.providers} options={available} labels={labels}
        onChange={(providers) => onChange({ providers })} disabled={disabled || enable.isPending} />
      {canEnableFlux && <div>
        <Button size="sm" loading={enable.isPending} onClick={() => enable.mutate({ fluxEnabled: true })}>Abilita FLUX Klein · LoRA</Button>
        {enable.error && <p className="callout callout--danger small">{enable.error.message}</p>}
      </div>}
      <h4>LoRA</h4>
      <details>
        <summary>Come scelgo un LoRA?</summary>
        <ul className="small">
          <li><strong>Sprite-to-Art</strong> aiuta a trasformare lo sprite in un'illustrazione che ne conserva i tratti. <strong>Stile</strong> influenza la resa, per esempio colori, pennellate e finitura.</li>
          <li>Prova prima un solo adattatore. Usa il valore iniziale come riferimento e abbassa l'intensità se l'effetto sovrasta i dettagli della fusione.</li>
          <li>Per FLUX il checkpoint segue l'adattatore selezionato. Il <Link to="/experiments">Laboratorio</Link> mostra le versioni registrate e le valutazioni di fedeltà e stile.</li>
        </ul>
      </details>
      {providers.length > 0 && !available.includes("flux") && !available.includes("pixai") && !canEnableFlux && (
        <p className="muted small">Le opzioni LoRA richiedono FLUX Klein o PixAI. Configura la chiave e, per FLUX, attiva il provider nelle <Link to="/settings">Impostazioni</Link>.</p>
      )}
      {!selected.some((id) => id === "flux" || id === "pixai") && (available.includes("flux") || available.includes("pixai")) &&
        <p className="muted small">Seleziona un provider con LoRA qui sopra per scegliere gli adattatori.</p>}
      {selected.includes("flux") && (
        <>
          <FluxFields value={flux} adapters={adapters} onChange={(value) => onChange({ flux: value })} />
          {flux.adapters.length > 0 && (
            <label className="small studio-lora__baseline">
              <input type="checkbox" checked={!!draft.compareFluxBaseline} onChange={(event) => onChange({ compareFluxBaseline: event.target.checked })} />
              Genera anche una versione senza LoRA per ogni immagine FLUX
            </label>
          )}
        </>
      )}
      {selected.includes("pixai") && <PixAIFields value={draft.pixai ?? defaultPixAI} onChange={(pixai) => onChange({ pixai })} />}
    </section>
  );
}
