import { CornerDownRight, Plus, RefreshCw, Sparkles, X } from "lucide-react";
import type { ArtConcept, SpriteAnalysisResult } from "../../api/types";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Segmented } from "../../components/ui/Segmented";

interface AnalysisPanelProps {
  result: SpriteAnalysisResult | undefined;
  loading: boolean;
  error: string | null;
  count: number;
  onCountChange: (count: number) => void;
  onAnalyze: (refresh?: boolean) => void;
  lockedFeatures: string[];
  onLockedFeaturesChange: (features: string[]) => void;
  onApplyConcept: (concept: ArtConcept) => void;
  onNewIdeaFromConcept: (concept: ArtConcept) => void;
  activeIdeaLabel: string | null;
}

export function AnalysisPanel(props: AnalysisPanelProps) {
  const { result, loading, error, count, lockedFeatures } = props;

  return (
    <section className="panel analysis" aria-label="Suggerimenti artistici">
      <header className="panel__header">
        <div>
          <h3>
            <Sparkles size={16} /> Suggerimenti AI
          </h3>
          <p className="muted">Analisi dello sprite: tratti da preservare e concept artistici modificabili.</p>
        </div>
      </header>

      <div className="analysis__controls">
        <Segmented
          size="sm"
          label="Numero di suggerimenti"
          value={String(count) as "1" | "3" | "5"}
          options={[
            { value: "1", label: "1" },
            { value: "3", label: "3" },
            { value: "5", label: "5" },
          ]}
          onChange={(v) => props.onCountChange(Number(v))}
        />
        <Button variant="primary" size="sm" icon={<Sparkles size={14} />} loading={loading} onClick={() => props.onAnalyze(false)}>
          {result ? "Aggiorna" : "Analizza sprite"}
        </Button>
        {result && (
          <Button variant="ghost" size="sm" iconOnly icon={<RefreshCw size={14} />} onClick={() => props.onAnalyze(true)} disabled={loading}>
            Nuova analisi (ignora cache)
          </Button>
        )}
      </div>

      {error && (
        <p className="callout callout--danger" role="alert">
          {error}
        </p>
      )}

      {result && (
        <div className="analysis__result">
          <div className="analysis__meta">
            {result.mock && <Badge tone="warning">mock</Badge>}
            {result.cached && <Badge tone="info">da cache</Badge>}
            <span className="mono muted">{result.model}</span>
          </div>
          <p className="analysis__description">{result.analysis.creature.description}</p>

          <h4 className="subhead">Tratti bloccati</h4>
          <p className="muted small">Inviati in tutti i prompt, per entrambi i provider. Rimuovi quelli non pertinenti.</p>
          <ul className="chips">
            {lockedFeatures.map((feature) => (
              <li key={feature} className="chip">
                {feature}
                <button
                  type="button"
                  aria-label={`Rimuovi ${feature}`}
                  onClick={() => props.onLockedFeaturesChange(lockedFeatures.filter((f) => f !== feature))}
                >
                  <X size={12} />
                </button>
              </li>
            ))}
            {lockedFeatures.length === 0 && <li className="muted small">Nessun tratto aggiuntivo.</li>}
          </ul>

          {result.analysis.creature.ambiguities.length > 0 && (
            <p className="callout callout--warning small">
              <strong>Ambiguità:</strong> {result.analysis.creature.ambiguities.join(" · ")}
            </p>
          )}

          <h4 className="subhead">Concept</h4>
          <ul className="concepts">
            {result.analysis.concepts.map((concept) => (
              <li key={concept.title} className="concept">
                <strong>{concept.title}</strong>
                <p>{concept.summary}</p>
                <div className="concept__tags">
                  {[concept.direction.style, concept.direction.background, concept.direction.mood].filter(Boolean).map((tag) => (
                    <span key={tag} className="tag">
                      {tag}
                    </span>
                  ))}
                </div>
                <div className="concept__actions">
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<CornerDownRight size={14} />}
                    onClick={() => props.onApplyConcept(concept)}
                    disabled={!props.activeIdeaLabel}
                    title={props.activeIdeaLabel ? `Compila "${props.activeIdeaLabel}"` : "Seleziona un'idea personalizzata"}
                  >
                    Applica
                  </Button>
                  <Button size="sm" variant="ghost" icon={<Plus size={14} />} onClick={() => props.onNewIdeaFromConcept(concept)}>
                    Nuova idea
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
