import { Compass, FlaskConical, Images, Settings2 } from "lucide-react";
import { NavLink, Outlet, useMatch } from "react-router-dom";
import { useSettings } from "./api/hooks";
import { QueueIndicator } from "./components/QueueIndicator";

const NAV = [
  { to: "/", label: "Explorer", icon: Compass, end: true },
  { to: "/gallery", label: "Galleria", icon: Images, end: false },
  { to: "/settings", label: "Impostazioni", icon: Settings2, end: false },
];

export function AppLayout() {
  const isExplorer = !!useMatch("/");
  const { data } = useSettings();
  const mockProviders = data?.providers.filter((p) => p.mock).map((p) => p.label) ?? [];

  return (
    <div className={isExplorer ? "app app--explorer" : "app"}>
      <header className="topbar">
        <NavLink to="/" className="brand" aria-label="TCG Fusion Studio — home">
          <img src="/favicon.svg" alt="" width={28} height={28} />
          <span>
            TCG <strong>Fusion Studio</strong>
          </span>
        </NavLink>
        <nav className="nav" aria-label="Navigazione principale">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => (isActive ? "nav__link is-active" : "nav__link")}>
              <Icon size={16} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <QueueIndicator />
      </header>

      {mockProviders.length > 0 && (
        <div className="mock-banner" role="note">
          <FlaskConical size={14} />
          <span>
            {isExplorer
              ? `Generazione simulata con ${mockProviders.join(" e ")}`
              : <>Modalità prototipo: {mockProviders.join(" e ")} {mockProviders.length > 1 ? "usano" : "usa"} un provider simulato (immagini segnaposto, nessun
                costo). Aggiungi le API key nel file <code>.env</code> per le generazioni reali.</>}
          </span>
        </div>
      )}

      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
