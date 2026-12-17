import { useEffect, useRef, useState } from "react";
import { CalendarView } from "../calendar/CalendarView";
import type { ViewMode } from "../calendar/period";
import { dialogOpen, isTypingTarget } from "../keyboard";
import type { RangeChoice } from "../table/rows";
import { TableView } from "../table/TableView";
import { CurrentBar } from "./CurrentBar";
import { RecoveryDialog } from "./RecoveryDialog";
import { SettingsView } from "./SettingsView";

const TABS = [
  { id: "calendar", label: "Calendrier", hint: "J / S" },
  { id: "table", label: "Tableau", hint: "T" },
  { id: "settings", label: "Réglages", hint: undefined },
] as const;

type Tab = (typeof TABS)[number]["id"];

export default function MainWindow() {
  const [tab, setTab] = useState<Tab>("calendar");
  // Gardés ici pour retrouver la même période en revenant sur un onglet.
  const [mode, setMode] = useState<ViewMode>("week");
  const [anchor, setAnchor] = useState(() => new Date());
  const [range, setRange] = useState<RangeChoice>({ preset: "thisWeek", from: "", to: "" });

  // T : tableau. J / S depuis un autre onglet : calendrier en vue Jour / Semaine
  // (dans le calendrier, ces touches sont gérées par la vue elle-même).
  const current = useRef(tab);
  useEffect(() => {
    current.current = tab;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || isTypingTarget(e.target) || dialogOpen()) return;
      const key = e.key.toLowerCase();
      if (key === "t") {
        e.preventDefault();
        setTab("table");
      } else if ((key === "j" || key === "s") && current.current !== "calendar") {
        e.preventDefault();
        setMode(key === "j" ? "day" : "week");
        setTab("calendar");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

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
            title={t.hint && `${t.label} (${t.hint})`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
      <main className={`content content-${tab}`}>
        {tab === "calendar" && (
          <CalendarView
            mode={mode}
            anchor={anchor}
            onModeChange={setMode}
            onAnchorChange={setAnchor}
          />
        )}
        {tab === "table" && <TableView range={range} onRangeChange={setRange} />}
        {tab === "settings" && <SettingsView />}
      </main>
      <RecoveryDialog />
    </div>
  );
}
