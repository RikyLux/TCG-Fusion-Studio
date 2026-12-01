import { ArrowLeft, Images, Palette, Plus, Send } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ApiError, api } from "../../api/client";
import { useAdapters, useInvalidateQueue, useSettings, useSpriteFusion } from "../../api/hooks";
import type { ArtConcept, SpriteAnalysisResult } from "../../api/types";
import { SpriteImage } from "../../components/SpriteImage";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { Spinner } from "../../components/ui/Spinner";
import { useToast } from "../../components/ui/Toast";
import { formatArtists, formatSpriteId, formatSpriteVariant, pad3, selectedProviders } from "../../lib/format";
import { AnalysisPanel } from "./AnalysisPanel";
import { IdeaCard } from "./IdeaCard";
import { createDraft, plannedJobCount, toIdeaInput, type IdeaDraft } from "./ideaDraft";

export function StudioPage() {
  const { spriteId = "" } = useParams();
  return <Studio key={spriteId} spriteId={spriteId} />;
}

function Studio({ spriteId }: { spriteId: string }) {
  const navigate = useNavigate();
  const toast = useToast();
  const invalidateQueue = useInvalidateQueue();
  const fusionQuery = useSpriteFusion(spriteId);
  const { data: settingsData } = useSettings();
  const availableProviders = settingsData?.providers.filter((provider) => provider.enabled).map(({ id }) => id) ?? [];
  const { data: adapters = [] } = useAdapters(availableProviders.includes("flux"));
  const sprite = fusionQuery.data?.sprites.find((s) => s.id === spriteId);
  const fusion = fusionQuery.data;
  const explorerHref = sprite ? `/?h=${sprite.headId}&b=${sprite.bodyId}&s=${encodeURIComponent(sprite.id)}` : "/";

  const defaults = useMemo(
    () => {
      const active = settingsData?.providers.filter((provider) => provider.enabled).map(({ id }) => id) ?? [];
      const configured = selectedProviders(settingsData?.settings.defaultProvider ?? "google").filter((id) => active.includes(id));
      return { providers: configured.length ? configured : active.slice(0, 1),
        quantity: settingsData?.settings.defaultQuantity ?? 1, flux: settingsData?.settings.fluxDefaults };
    },
    [settingsData],
  );

  const [drafts, setDrafts] = useState<IdeaDraft[]>(() => [createDraft(defaults)]);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [blocking, setBlocking] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);

  const [analysisCount, setAnalysisCount] = useState(3);
  const [analysis, setAnalysis] = useState<SpriteAnalysisResult>();
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [lockedFeatures, setLockedFeatures] = useState<string[]>([]);

  // Le impostazioni arrivano dopo il primo render: allinea le bozze non ancora toccate al provider predefinito.
  const appliedDefaults = useRef(false);
  useEffect(() => {
    if (!settingsData || appliedDefaults.current) return;
    appliedDefaults.current = true;
    setDrafts((all) => all.map((d) => ({ ...d, providers: defaults.providers, quantity: defaults.quantity, flux: defaults.flux })));
  }, [settingsData, defaults]);

  const concepts = analysis?.analysis.concepts ?? [];
  const pendingDrafts = drafts.filter((d) => d.status !== "submitted");
  const totalJobs = pendingDrafts.reduce((sum, d) => sum + plannedJobCount(d), 0);
  const hasBlocking = pendingDrafts.some((d) => blocking[d.key]);
  const activeDraft = drafts.find((d) => d.key === activeKey && d.mode === "custom" && d.status !== "submitted");

  const updateDraft = useCallback((key: string, patch: Partial<IdeaDraft>) => {
    setDrafts((all) => all.map((d) => (d.key === key ? { ...d, ...patch, error: patch.error } : d)));
  }, []);

  const blockingHandlers = useMemo(() => {
    const handlers: Record<string, (value: boolean) => void> = {};
    for (const d of drafts) handlers[d.key] = (value) => setBlocking((b) => (b[d.key] === value ? b : { ...b, [d.key]: value }));
    return handlers;
  }, [drafts]);

  const addDraft = (patch: Partial<IdeaDraft> = {}) => {
    const draft = createDraft(defaults, patch);
    setDrafts((all) => [...all, draft]);
    setActiveKey(draft.key);
  };

  const runAnalysis = async (refresh = false) => {
    setAnalysisLoading(true);
    setAnalysisError(null);
    try {
      const result = await api.analyze(spriteId, analysisCount, refresh);
      setAnalysis(result);
      setLockedFeatures(result.analysis.creature.lockedFeatures);
    } catch (error) {
      setAnalysisError((error as Error).message);
    } finally {
      setAnalysisLoading(false);
    }
  };

  const conceptToDirection = (concept: ArtConcept) => ({ ...concept.direction });

  const submit = async () => {
    setSubmitting(true);
    let queued = 0;
    let failures = 0;
    for (const draft of pendingDrafts) {
      updateDraft(draft.key, { status: "submitting", error: undefined });
      try {
        const result = await api.createIdea(spriteId, toIdeaInput(draft, { concepts, lockedFeatures }), draft.requestKey);
        queued += result.jobs.length;
        updateDraft(draft.key, { status: "submitted" });
      } catch (error) {
        failures++;
        const message =
          error instanceof ApiError && error.code === "prompt_conflict"
            ? "Risolvi i conflitti evidenziati prima dell'invio."
            : (error as Error).message;
        updateDraft(draft.key, { status: "error", error: message });
      }
    }
    setSubmitting(false);
    invalidateQueue();

    if (queued > 0) {
      toast.show({
        tone: "success",
        title: `${queued} generazioni in coda`,
        description: "Procedono in background: puoi continuare a esplorare.",
        action: { label: "Apri galleria", onClick: () => navigate("/gallery") },
      });
    }
    if (failures === 0 && sprite) {
      navigate(explorerHref, { replace: true });
    }
  };

  if (fusionQuery.isLoading)
    return (
      <div className="page page--center">
        <Spinner size={28} />
      </div>
    );
  if (!fusion || !sprite)
    return (
      <EmptyState title="Sprite non trovato" action={<Link to="/">Torna all'Explorer</Link>}>
        {fusionQuery.error?.message ?? `Lo sprite ${formatSpriteId(spriteId)} non esiste nella sorgente dati.`}
      </EmptyState>
    );

  return (
    <div className="page studio">
      <header className="page__header">
        <div>
          <Link to={explorerHref} className="back-link">
            <ArrowLeft size={16} /> Explorer
          </Link>
          <span className="eyebrow">Configurazione illustrazioni</span>
          <h1>{fusion.name}</h1>
        </div>
        <p className="page__lede">Crea una o più idee indipendenti. Ogni idea usa questo sprite come riferimento visivo.</p>
      </header>

      <div className="studio__layout">
        <aside className="studio__aside">
          <section className="panel reference">
            <div className="reference__sprite">
              <SpriteImage src={sprite.url} alt={`Sprite ${fusion.name}`} size="100%" />
            </div>
            <dl className="reference__meta">
              <div>
                <dt>Testa</dt>
                <dd>
                  {fusion.head.name} <span className="mono muted">#{pad3(fusion.head.id)}</span>
                </dd>
              </div>
              <div>
                <dt>Corpo</dt>
                <dd>
                  {fusion.body.name} <span className="mono muted">#{pad3(fusion.body.id)}</span>
                </dd>
              </div>
              <div>
                <dt>Sprite</dt>
                <dd className="mono">
                  {formatSpriteId(sprite.id)} ({formatSpriteVariant(sprite, sprite.id === fusion.sprites[0]?.id)})
                </dd>
              </div>
              <div>
                <dt>
                  <Palette size={13} /> Artisti
                </dt>
                <dd className={sprite.artists?.length ? undefined : "muted"}>{formatArtists(sprite.artists)}</dd>
              </div>
            </dl>
          </section>

          <AnalysisPanel
            result={analysis}
            loading={analysisLoading}
            error={analysisError}
            count={analysisCount}
            onCountChange={setAnalysisCount}
            onAnalyze={(refresh) => void runAnalysis(refresh)}
            lockedFeatures={lockedFeatures}
            onLockedFeaturesChange={setLockedFeatures}
            activeIdeaLabel={activeDraft ? activeDraft.title || `Idea ${drafts.indexOf(activeDraft) + 1}` : null}
            onApplyConcept={(concept) => activeDraft && updateDraft(activeDraft.key, { direction: conceptToDirection(concept), title: activeDraft.title || concept.title })}
            onNewIdeaFromConcept={(concept) => addDraft({ title: concept.title, direction: conceptToDirection(concept) })}
          />
        </aside>

        <section className="studio__ideas" aria-label="Idee artistiche">
          {drafts.map((draft, index) => (
            <IdeaCard
              key={draft.key}
              index={index}
              draft={draft}
              concepts={concepts}
              lockedFeatures={lockedFeatures}
              providers={settingsData?.providers ?? []}
              adapters={adapters}
              active={draft.key === activeKey}
              canRemove={drafts.length > 1}
              onActivate={() => setActiveKey(draft.key)}
              onChange={(patch) => updateDraft(draft.key, patch)}
              onRemove={() => setDrafts((all) => all.filter((d) => d.key !== draft.key))}
              onBlockingChange={blockingHandlers[draft.key]!}
            />
          ))}

          <button type="button" className="add-idea" onClick={() => addDraft()}>
            <Plus size={18} /> Aggiungi un'altra idea
          </button>
        </section>
      </div>

      <footer className="submit-bar">
        <div className="submit-bar__summary">
          <strong>{totalJobs}</strong> {totalJobs === 1 ? "immagine" : "immagini"} da {pendingDrafts.length}{" "}
          {pendingDrafts.length === 1 ? "idea" : "idee"}
          {hasBlocking && <span className="submit-bar__warning">· verifica la configurazione delle idee</span>}
        </div>
        <div className="submit-bar__actions">
          <Link to="/gallery" className="btn btn--ghost btn--md">
            <Images size={16} /> <span>Galleria</span>
          </Link>
          <Button
            variant="primary"
            size="lg"
            icon={<Send size={18} />}
            onClick={() => void submit()}
            loading={submitting}
            disabled={totalJobs === 0 || hasBlocking}
          >
            Metti in coda
          </Button>
        </div>
      </footer>
    </div>
  );
}
