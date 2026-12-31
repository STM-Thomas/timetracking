import { useEffect, useRef, useState } from "react";
import { CalendarView } from "../calendar/CalendarView";
import type { ViewMode } from "../calendar/period";
import { CatalogView } from "../catalog/CatalogView";
import { JiraView } from "../jira/JiraView";
import { dialogOpen, isTypingTarget } from "../keyboard";
import { usePreferences } from "../preferences/context";
import { formatKey, matches, type AppKeyAction } from "../preferences/keymap";
import type { RangeChoice } from "../table/rows";
import { TableView } from "../table/TableView";
import { CurrentBar } from "./CurrentBar";
import { AwayDialog } from "./AwayDialog";
import { RecoveryDialog } from "./RecoveryDialog";
import { SettingsView } from "./SettingsView";

const TABS: { id: string; label: string; keys: AppKeyAction[] }[] = [
  { id: "calendar", label: "Calendrier", keys: ["dayView", "weekView"] },
  { id: "table", label: "Tableau", keys: ["tableTab"] },
  { id: "catalog", label: "Activités", keys: ["catalogTab"] },
  { id: "jira", label: "JIRA", keys: [] },
  { id: "settings", label: "Réglages", keys: [] },
];

type Tab = "calendar" | "table" | "catalog" | "jira" | "settings";

/** Fenêtre principale (à placer dans un `PreferencesProvider`). */
export default function MainWindow() {
  const [tab, setTab] = useState<Tab>("calendar");
  // Gardés ici pour retrouver la même période en revenant sur un onglet.
  const [mode, setMode] = useState<ViewMode>("week");
  const [anchor, setAnchor] = useState(() => new Date());
  const [range, setRange] = useState<RangeChoice>({ preset: "thisWeek", from: "", to: "" });
  const [jiraRange, setJiraRange] = useState<RangeChoice>({
    preset: "thisWeek",
    from: "",
    to: "",
  });
  const { keymap } = usePreferences();

  // T : tableau, C : catalogue. J / S depuis un autre onglet : calendrier en
  // vue Jour / Semaine (dans le calendrier, ces touches sont gérées par la vue
  // elle-même). Toutes ces touches sont personnalisables.
  const latest = useRef({ tab, keymap });
  useEffect(() => {
    latest.current = { tab, keymap };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || dialogOpen()) return;
      const { tab, keymap } = latest.current;
      const go = (next: Tab, before?: () => void) => {
        e.preventDefault();
        before?.();
        setTab(next);
      };
      if (matches(keymap, "tableTab", e)) go("table");
      else if (matches(keymap, "catalogTab", e)) go("catalog");
      else if (tab !== "calendar" && matches(keymap, "dayView", e))
        go("calendar", () => setMode("day"));
      else if (tab !== "calendar" && matches(keymap, "weekView", e))
        go("calendar", () => setMode("week"));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="main-window">
      <CurrentBar />
      <nav className="tabs" role="tablist">
        {TABS.map((t) => {
          const hint = t.keys
            .map((k) => keymap[k])
            .filter((k): k is string => k !== null)
            .map(formatKey)
            .join(" / ");
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              className={tab === t.id ? "active" : undefined}
              title={hint ? `${t.label} (${hint})` : undefined}
              onClick={() => setTab(t.id as Tab)}
            >
              {t.label}
            </button>
          );
        })}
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
        {tab === "catalog" && <CatalogView />}
        {tab === "jira" && (
          <JiraView
            range={jiraRange}
            onRangeChange={setJiraRange}
            onOpenSettings={() => setTab("settings")}
          />
        )}
        {tab === "settings" && <SettingsView />}
      </main>
      <RecoveryDialog />
      <AwayDialog />
    </div>
  );
}
