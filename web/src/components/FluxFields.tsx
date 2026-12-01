import type { FluxOptions, LoraAdapter, LoraKind } from "../api/types";
import { Link } from "react-router-dom";

export const defaultFlux: FluxOptions = { checkpoint: "distilled", quality: "standard", adapters: [] };
export const loraKindLabel: Record<LoraKind, string> = { "sprite-to-art": "Sprite-to-Art", style: "Stile" };

export function FluxFields({ value, adapters, onChange }: { value: FluxOptions; adapters: LoraAdapter[]; onChange: (options: FluxOptions) => void }) {
  return (
    <div className="flux-fields">
      <label className="field">
        <span className="field__label">Checkpoint FLUX</span>
        <select className="input" value={value.checkpoint}
          onChange={(event) => onChange({ ...value, checkpoint: event.target.value as FluxOptions["checkpoint"], adapters: [] })}>
          <option value="distilled">Distilled</option><option value="base">Base</option>
        </select>
      </label>
      <label className="field">
        <span className="field__label">Risoluzione FLUX</span>
        <select className="input" value={value.quality} onChange={(event) => onChange({ ...value, quality: event.target.value as FluxOptions["quality"] })}>
          <option value="draft">Bozza · 640 × 896</option>
          <option value="standard">Standard · 960 × 1344</option>
          <option value="high">Alta · 1280 × 1792</option>
        </select>
      </label>
      {(["sprite-to-art", "style"] as const).map((kind) => {
        const options = adapters.filter((adapter) => adapter.kind === kind);
        const selected = value.adapters.find(({ id }) => options.some((adapter) => adapter.id === id));
        const selectedAdapter = options.find(({ id }) => id === selected?.id);
        const update = (id: string, scale: number) => {
          const adapter = options.find((option) => option.id === id);
          const checkpoint = adapter?.checkpoint ?? value.checkpoint;
          const other = value.adapters.filter((option) => adapters.some((entry) =>
            entry.id === option.id && entry.kind !== kind && entry.checkpoint === checkpoint));
          onChange({ ...value, checkpoint, adapters: adapter ? [...other, { id, scale }] : other });
        };
        return (
          <div className="field" key={kind}>
            <label className="field">
              <span className="field__label">LoRA {loraKindLabel[kind]}</span>
              <select className="input" value={selected?.id ?? ""} disabled={options.length === 0} onChange={(event) => update(event.target.value, 1)}>
                <option value="">Senza LoRA</option>
                {options.map((adapter) => (
                  <option value={adapter.id} key={adapter.id}>
                    {adapter.name} · {adapter.version} · {adapter.checkpoint === "base" ? "Base" : "Distilled"}{adapter.validation ? "" : " · da validare"}
                  </option>
                ))}
              </select>
            </label>
            {options.length === 0 && <small className="muted">Registra un adattatore di questo tipo nel <Link to="/experiments">Laboratorio</Link>.</small>}
            {selectedAdapter?.trigger && <small className="muted">Parola chiave aggiunta al prompt: {selectedAdapter.trigger}</small>}
            {selected && <label className="field">
              <span className="field__label">Intensità {selected.scale.toFixed(1)}</span>
              <input type="range" min={0.1} max={2} step={0.1} value={selected.scale} onChange={(event) => update(selected.id, Number(event.target.value))} />
            </label>}
          </div>
        );
      })}
    </div>
  );
}
