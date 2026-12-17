import { ActivityName } from "../components/ActivityName";
import { formatDuration } from "../format";
import { activityColor } from "./colors";
import type { ActivityTotal, ViewMode } from "./period";

/** Total de la période affichée et répartition par activité. */
export function PeriodSummary({
  mode,
  total,
  breakdown,
}: {
  mode: ViewMode;
  total: number;
  breakdown: ActivityTotal[];
}) {
  const max = breakdown[0]?.ms ?? 0;
  return (
    <aside className="period-summary" aria-label="Récapitulatif de la période">
      <div className="summary-total">
        <span className="muted">{mode === "day" ? "Total du jour" : "Total de la semaine"}</span>
        <strong>{formatDuration(total)}</strong>
      </div>
      <h3>Par activité</h3>
      {breakdown.length === 0 ? (
        <p className="muted">Aucune activité sur cette période.</p>
      ) : (
        <ul className="breakdown">
          {breakdown.map(({ activity, ms }) => {
            const percent = total > 0 ? Math.round((ms / total) * 100) : 0;
            return (
              <li
                key={activity.id}
                title={`${activity.name} : ${formatDuration(ms)} (${percent} %)`}
              >
                <div className="breakdown-row">
                  <span className="swatch" style={{ background: activityColor(activity) }} />
                  <span className="breakdown-name">
                    <ActivityName activity={activity} link />
                  </span>
                  <span className="breakdown-value">{formatDuration(ms)}</span>
                  <span className="breakdown-percent muted">{percent} %</span>
                </div>
                <div className="breakdown-track">
                  <div
                    className="breakdown-bar"
                    style={{
                      width: `${max > 0 ? (ms / max) * 100 : 0}%`,
                      background: activityColor(activity),
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
