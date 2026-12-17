import { useState } from "react";
import { CurrentBar } from "./CurrentBar";
import { RecoveryDialog } from "./RecoveryDialog";
import { SettingsView } from "./SettingsView";
import { TodayView } from "./TodayView";

const TABS = [
  { id: "today", label: "Aujourd'hui" },
  { id: "settings", label: "Réglages" },
] as const;

type Tab = (typeof TABS)[number]["id"];

export default function MainWindow() {
  const [tab, setTab] = useState<Tab>("today");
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
      <main className="content">{tab === "today" ? <TodayView /> : <SettingsView />}</main>
      <RecoveryDialog />
    </div>
  );
}
