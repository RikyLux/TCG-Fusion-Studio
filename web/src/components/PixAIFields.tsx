import { Plus, X } from "lucide-react";
import type { PixAIOptions } from "../api/types";
import { Button } from "./ui/Button";

export const defaultPixAI: PixAIOptions = { loras: [] };

export function validPixAI(options: PixAIOptions) {
  const ids = options.loras.map(({ versionId }) => versionId);
  return ids.every((id) => /^\d{1,24}$/.test(id)) && new Set(ids).size === ids.length;
}

export function PixAIFields({ value, onChange }: { value: PixAIOptions; onChange: (options: PixAIOptions) => void }) {
  return (
    <fieldset className="lab-form">
      <legend className="field__label">LoRA PixAI · Tsubaki.3</legend>
      <p className="muted small">Usa l'ID numerico della versione LoRA compatibile con Tsubaki.3 che hai scelto su PixAI. Se l'effetto è troppo forte, abbassa il peso da 0,80.</p>
      {value.loras.map((lora, index) => {
        const update = (patch: Partial<typeof lora>) =>
          onChange({ loras: value.loras.map((entry, i) => i === index ? { ...entry, ...patch } : entry) });
        return (
          <div className="lab-inline" key={index}>
            <label className="field lab-grow">
              <span className="field__label">ID versione LoRA {index + 1}</span>
              <input className="input" inputMode="numeric" maxLength={24} value={lora.versionId}
                onChange={(event) => update({ versionId: event.target.value.replace(/\D/g, "") })} />
            </label>
            <label className="field">
              <span className="field__label">Intensità {lora.weight.toFixed(2)}</span>
              <input type="range" min={0} max={1} step={0.05} value={lora.weight}
                onChange={(event) => update({ weight: Number(event.target.value) })} />
            </label>
            <Button iconOnly size="sm" variant="ghost" icon={<X size={15} />}
              onClick={() => onChange({ loras: value.loras.filter((_, i) => i !== index) })}>Rimuovi LoRA</Button>
          </div>
        );
      })}
      {!validPixAI(value) && <p className="muted small" role="status">Indica ID di versione numerici e distinti.</p>}
      {value.loras.length < 15 && (
        <div><Button size="sm" variant="ghost" icon={<Plus size={15} />}
          onClick={() => onChange({ loras: [...value.loras, { versionId: "", weight: 0.8 }] })}>Aggiungi LoRA PixAI</Button></div>
      )}
    </fieldset>
  );
}
