import clsx from "clsx";
import { Link } from "react-router-dom";
import { useQueueSummary } from "../api/hooks";

/** Stato sintetico della coda, sempre visibile: le generazioni procedono in background. */
export function QueueIndicator() {
  const { data } = useQueueSummary();
  if (!data) return null;
  const active = data.queued + data.running;
  return (
    <Link to="/gallery" className={clsx("queue-pill", active > 0 && "is-active")} aria-label="Stato della coda di generazione">
      <span className="queue-pill__dot" aria-hidden />
      {active > 0 ? (
        <span>
          {data.running} in corso · {data.queued} in coda
        </span>
      ) : (
        <span>Coda libera</span>
      )}
      {data.failed > 0 && <span className="queue-pill__failed">{data.failed} falliti</span>}
    </Link>
  );
}
