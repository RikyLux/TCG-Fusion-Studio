import { ChartNoAxesColumn, Compass, FlaskConical, Images, Settings2 } from "lucide-react";
import { NavLink, Outlet, useMatch } from "react-router-dom";
import { QueueIndicator } from "./components/QueueIndicator";

const NAV = [
  { to: "/", label: "Explorer", icon: Compass, end: true },
  { to: "/gallery", label: "Galleria", icon: Images, end: false },
  { to: "/analytics", label: "Analytics", icon: ChartNoAxesColumn, end: false },
  { to: "/experiments", label: "Laboratorio", icon: FlaskConical, end: false },
  { to: "/settings", label: "Impostazioni", icon: Settings2, end: false },
];

export function AppLayout() {
  const isExplorer = !!useMatch("/");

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

      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
