import type { ProviderChoice, ProviderId } from "../api/types";
import { providerLabel, selectedProviders } from "../lib/format";
import { Button } from "./ui/Button";

export function ProviderChecks({ value, options, onChange, label, disabled, labels }: {
  value: ProviderChoice; options: ProviderId[]; onChange: (choice: ProviderChoice) => void; label: string; disabled?: boolean;
  labels?: Partial<Record<ProviderId, string>>;
}) {
  const selected = selectedProviders(value);
  return (
    <div className="provider-checks" role="group" aria-label={label}>
      {options.map((provider) => {
        const active = selected.includes(provider);
        return (
          <Button key={provider} size="sm" variant={active ? "primary" : "secondary"} aria-pressed={active}
            disabled={disabled || (active && selected.filter((item) => options.includes(item)).length === 1)}
            onClick={() => onChange(active ? selected.filter((item) => item !== provider) : [...selected, provider])}>
            {labels?.[provider] ?? providerLabel[provider]}
          </Button>
        );
      })}
      {!options.length && <span className="muted small">Configura almeno una chiave API.</span>}
    </div>
  );
}
