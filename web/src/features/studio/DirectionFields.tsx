import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import type { ArtDirection } from "../../api/types";

type FieldKey = keyof ArtDirection;

interface FieldDef {
  key: FieldKey;
  label: string;
  placeholder: string;
  suggestions?: string[];
}

const PRIMARY_FIELDS: FieldDef[] = [
  {
    key: "style",
    label: "Stile artistico",
    placeholder: "es. acquerello, anime, dark fantasy…",
    suggestions: ["Acquerello", "Anime key visual", "Fantasy epico", "Dark fantasy", "Rendering 3D stilizzato", "Pittura a olio digitale", "Ink wash", "Pastello morbido"],
  },
  {
    key: "background",
    label: "Ambientazione e sfondo",
    placeholder: "es. foresta nebbiosa all'alba",
    suggestions: ["Foresta nebbiosa", "Grotta di cristalli", "Barriera corallina", "Cratere vulcanico", "Rovine antiche", "Tundra ghiacciata", "Cielo stellato"],
  },
];

const SECONDARY_FIELDS: FieldDef[] = [
  { key: "scene", label: "Scena / azione", placeholder: "es. sta per spiccare un salto" },
  { key: "pose", label: "Posa", placeholder: "es. tre quarti, sguardo verso l'alto" },
  { key: "mood", label: "Atmosfera", placeholder: "es. misteriosa, serena" },
  { key: "lighting", label: "Illuminazione", placeholder: "es. controluce dorato", suggestions: ["Controluce dorato", "Luce lunare", "Bioluminescenza", "Luce drammatica dal basso", "Luce diffusa nebbiosa"] },
  { key: "camera", label: "Inquadratura", placeholder: "es. dal basso, eye level" },
  { key: "composition", label: "Composizione", placeholder: "es. soggetto centrato, spazio negativo in alto" },
  { key: "medium", label: "Medium", placeholder: "es. olio su tela, digitale" },
  { key: "environmentPalette", label: "Palette ambiente", placeholder: "es. viola, oro, blu notte" },
];

interface DirectionFieldsProps {
  value: ArtDirection;
  onChange: (direction: ArtDirection) => void;
}

export function DirectionFields({ value, onChange }: DirectionFieldsProps) {
  const id = useId();
  const filledSecondary = SECONDARY_FIELDS.filter((f) => value[f.key]?.trim()).length;
  const [expanded, setExpanded] = useState(filledSecondary > 0);
  const set = (key: FieldKey, text: string) => onChange({ ...value, [key]: text });

  const renderField = (field: FieldDef) => (
    <label key={field.key} className="field">
      <span className="field__label">{field.label}</span>
      <input
        className="input"
        value={value[field.key] ?? ""}
        onChange={(e) => set(field.key, e.target.value)}
        placeholder={field.placeholder}
        list={field.suggestions ? `${id}-${field.key}` : undefined}
        maxLength={400}
      />
      {field.suggestions && (
        <datalist id={`${id}-${field.key}`}>
          {field.suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
    </label>
  );

  return (
    <div className="direction">
      <div className="direction__grid">{PRIMARY_FIELDS.map(renderField)}</div>

      <button type="button" className="disclosure" onClick={() => setExpanded((e) => !e)} aria-expanded={expanded}>
        <ChevronDown size={16} className="disclosure__icon" />
        Posa, atmosfera, luce e altro <span className="muted">(facoltativi{filledSecondary ? ` · ${filledSecondary} compilati` : ""})</span>
      </button>
      {expanded && <div className="direction__grid direction__grid--secondary">{SECONDARY_FIELDS.map(renderField)}</div>}

      <label className="field">
        <span className="field__label">Indicazioni aggiuntive</span>
        <textarea
          className="input textarea"
          rows={2}
          value={value.additionalDetails ?? ""}
          onChange={(e) => set("additionalDetails", e.target.value)}
          placeholder="Dettagli liberi: oggetti, elementi di scena, riferimenti di stile…"
          maxLength={1000}
        />
      </label>
    </div>
  );
}
