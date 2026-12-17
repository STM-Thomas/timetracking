import { useState } from "react";
import { CalendarView } from "../calendar/CalendarView";
import type { ViewMode } from "../calendar/period";
import { CurrentBar } from "./CurrentBar";
import { RecoveryDialog } from "./RecoveryDialog";
import { SettingsView } from "./SettingsView";

const TABS = [
  { id: "calendar", label: "Calendrier" },
  { id: "settings", label: "Réglages" },
] as const;

type Tab = (typeof TABS)[number]["id"];

export default function MainWindow() {
  const [tab, setTab] = useState<Tab>("calendar");
  // Gardés ici pour retrouver la même période en revenant au calendrier.
  const [mode, setMode] = useState<ViewMode>("week");
  const [anchor, setAnchor] = useState(() => new Date());

  return (
    <div className="main-window">
      <CurrentBar />
      <nav className="tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? "active" : undefined}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
      <main className={`content content-${tab}`}>
        {tab === "calendar" ? (
          <CalendarView
            mode={mode}
            anchor={anchor}
            onModeChange={setMode}
            onAnchorChange={setAnchor}
          />
        ) : (
          <SettingsView />
        )}
      </main>
      <RecoveryDialog />
    </div>
  );
}
